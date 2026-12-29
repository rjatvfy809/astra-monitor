/*!
 * Copyright (C) 2023 Lju
 *
 * This file is part of Astra Monitor extension for GNOME Shell.
 * [https://github.com/AstraExt/astra-monitor]
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import Utils from '../utils/utils.js';
import Config from '../config.js';
import Monitor from '../monitor.js';
import CancellableTaskManager from '../utils/cancellableTaskManager.js';
import { NpuUsage, isGpuMetricsSupported, parseGpuMetrics } from './npuMetrics.js';
import { busyTimeLoad, ueventDriver } from './npuSysfs.js';
import { parseSysfsNumber } from '../gpu/intelGpuUtils.js';

export type NpuSource = {
    vendor: 'AMD' | 'Intel';
    /** AMD: the gpu_metrics attribute, Intel: the sysfs directory of the NPU device */
    path: string;
};

/**
 * NPU monitor.
 *
 * AMD Ryzen AI: the amdgpu driver of the APU publishes the NPU (IPU) telemetry in the
 * `gpu_metrics` sysfs attribute. Intel: the intel_vpu driver publishes counters in sysfs.
 * No external tool and no root privileges are required, and reading them doesn't wake up
 * the NPU.
 */
export default class NpuMonitor extends Monitor {
    private updateNpuUsageTask: CancellableTaskManager<boolean>;

    /** undefined: not searched yet, null: no supported NPU */
    private source: NpuSource | null | undefined;

    /** driver of an NPU that is present but doesn't report its usage */
    unsupportedDriver: string | null = null;

    private previousBusy?: { time: number; busy: number };

    constructor() {
        super('NPU Monitor');

        this.updateNpuUsageTask = new CancellableTaskManager();
        this.reset();

        const enabled = Config.get_boolean('npu-header-show');
        if(enabled) this.start();

        Config.connect(this, 'changed::npu-header-show', () => {
            if(Config.get_boolean('npu-header-show')) this.start();
            else this.stop();
        });

        Config.connect(this, 'changed::npu-update', this.restart.bind(this));
    }

    get updateFrequency() {
        return Config.get_double('npu-update');
    }

    /** false only after a search has found no supported NPU */
    get isAvailable(): boolean {
        return this.source !== null;
    }

    get vendor(): NpuSource['vendor'] | undefined {
        return this.source?.vendor;
    }

    reset() {
        this.updateNpuUsageTask?.cancel();
        this.source = undefined;
        this.unsupportedDriver = null;
        this.previousBusy = undefined;
    }

    override restart() {
        if(!Config.get_boolean('npu-header-show')) return;
        super.restart();
    }

    override stop() {
        super.stop();
        this.reset();
    }

    update(): boolean {
        Utils.verbose('Updating NPU Monitor');

        if(Config.get_boolean('npu-header-show')) {
            this.runTask({
                key: 'npuUsage',
                task: this.updateNpuUsageTask,
                run: this.updateNpuUsage.bind(this),
                callback: () => this.notify('npuUsage'),
            });
        }
        return true;
    }

    async updateNpuUsage(): Promise<boolean> {
        const cancellable = this.updateNpuUsageTask.cancellable;

        if(this.source === undefined) {
            const source = await this.findSourceAsync(cancellable);
            if(cancellable.is_cancelled()) return false;
            this.source = source;
        }
        if(this.source === null) return true;

        let usage: NpuUsage | null = null;
        try {
            if(this.source.vendor === 'AMD') {
                usage = parseGpuMetrics(await this.readBytesAsync(this.source.path, cancellable));
            } else {
                usage = await this.readIntelUsageAsync(this.source.path, cancellable);
                // the first reading only sets the reference of the busy time counter
                if(usage === null) return false;
            }
        } catch(e: any) {
            Utils.log(`Error reading NPU metrics: ${e.message}`);
        }
        if(cancellable.is_cancelled()) return false;

        // a failed reading is kept as a gap to not alter the time scale of the graphs
        this.pushUsageHistory('npuUsage', usage);
        return true;
    }

    private async readIntelUsageAsync(
        path: string,
        cancellable: Gio.Cancellable
    ): Promise<NpuUsage | null> {
        const busy = await this.readNumberAsync(`${path}/npu_busy_time_us`, cancellable);
        if(busy === null) throw new Error(`Failed to read ${path}/npu_busy_time_us`);

        const time = GLib.get_monotonic_time();
        const previous = this.previousBusy;
        this.previousBusy = { time, busy };

        const total = busyTimeLoad(previous?.busy, busy, time - (previous?.time ?? time));
        if(total === null) return null;

        // Optional attributes, added by newer kernels, with their older names
        const [memory, clock, maxClock] = await Promise.all(
            [
                ['npu_memory_utilization'],
                ['freq/current_freq', 'npu_current_frequency_mhz'],
                ['freq/hw_max_freq', 'npu_max_frequency_mhz'],
            ].map(async names => {
                for(const name of names) {
                    // the names are alternatives: stop at the first one that exists
                    // eslint-disable-next-line no-await-in-loop
                    const value = await this.readNumberAsync(`${path}/${name}`, cancellable);
                    if(value !== null) return value;
                }
                return null;
            })
        );

        return {
            total,
            columns: [],
            power: null,
            clock,
            mpClock: null,
            reads: null,
            writes: null,
            memory,
            maxClock,
        };
    }

    private async readNumberAsync(
        path: string,
        cancellable: Gio.Cancellable
    ): Promise<number | null> {
        if(!GLib.file_test(path, GLib.FileTest.EXISTS)) return null;
        try {
            const content = new TextDecoder().decode(await this.readBytesAsync(path, cancellable));
            return parseSysfsNumber(content) ?? null;
        } catch(e: any) {
            return null;
        }
    }

    private listNodes(path: string, pattern: RegExp): string[] {
        const nodes: string[] = [];
        if(!GLib.file_test(path, GLib.FileTest.IS_DIR)) return nodes;
        try {
            const dir = GLib.Dir.open(path, 0);
            let name: string | null;
            while((name = dir.read_name()) !== null) {
                if(pattern.test(name)) nodes.push(name);
            }
            dir.close();
        } catch(e: any) {
            Utils.log(`Error listing ${path}: ${e.message}`);
        }
        return nodes.sort();
    }

    private async findSourceAsync(cancellable: Gio.Cancellable): Promise<NpuSource | null> {
        const drmPath = '/sys/class/drm';
        for(const card of this.listNodes(drmPath, /^card\d+$/)) {
            const path = `${drmPath}/${card}/device/gpu_metrics`;
            if(!GLib.file_test(path, GLib.FileTest.EXISTS)) continue;

            try {
                // cards are probed one at a time to stop at the first supported one
                // eslint-disable-next-line no-await-in-loop
                if(isGpuMetricsSupported(await this.readBytesAsync(path, cancellable)))
                    return { vendor: 'AMD', path };
            } catch(e: any) {
                Utils.log(`Error reading ${path}: ${e.message}`);
            }
        }

        const accelPath = '/sys/class/accel';
        for(const accel of this.listNodes(accelPath, /^accel\d+$/)) {
            const path = `${accelPath}/${accel}/device`;
            if(GLib.file_test(`${path}/npu_busy_time_us`, GLib.FileTest.EXISTS))
                return { vendor: 'Intel', path };

            try {
                const uevent = new TextDecoder().decode(
                    // eslint-disable-next-line no-await-in-loop
                    await this.readBytesAsync(`${path}/uevent`, cancellable)
                );
                this.unsupportedDriver = ueventDriver(uevent);
            } catch(e: any) {
                Utils.log(`Error reading ${path}/uevent: ${e.message}`);
            }
        }
        return null;
    }

    private readBytesAsync(path: string, cancellable: Gio.Cancellable): Promise<Uint8Array> {
        return new Promise((resolve, reject) => {
            const file = Gio.File.new_for_path(path);
            file.load_contents_async(cancellable, (_source, result) => {
                try {
                    const [success, contents] = file.load_contents_finish(result);
                    if(success) resolve(contents);
                    else reject(new Error(`Failed to read ${path}`));
                } catch(e) {
                    reject(e);
                }
            });
        });
    }

    override destroy() {
        this.stop();
        Config.clear(this);
        this.updateNpuUsageTask?.cancel();
        this.updateNpuUsageTask = undefined as any;
        super.destroy();
    }
}
