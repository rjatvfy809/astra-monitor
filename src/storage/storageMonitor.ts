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

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import Config from '../config.js';
import Utils, { DiskInfo } from '../utils/utils.js';
import Monitor from '../monitor.js';
import CancellableTaskManager from '../utils/cancellableTaskManager.js';
import PromiseValueHolder, { PromiseValueHolderStore } from '../utils/promiseValueHolder.js';
import TopProcessesCache from '../utils/topProcessesCache.js';
import ContinuousTaskManager, {
    ContinuousTaskManagerData,
} from '../utils/continuousTaskManager.js';

export type StorageUsage = {
    size: number;
    usePercentage: number;
};

export type BlockDevice = {
    id: string;
    uuid: string;
    name: string;
    kname: string;
    pkname: string;
    label: string;
    type: string;
    subsystems: string[];
    mountpoints: string[];
    vendor: string;
    model: string;
    path: string;
    removable: boolean;
    readonly: boolean;
    state: string;
    owner: string;
    size: number;
    usage: number;
    filesystem: string;
    parents: BlockDevice[];
};

export type BlockDeviceData = {
    parent?: BlockDeviceData | null;
    alignment: number;
    'id-link': string;
    id: string;
    'disc-aln': number;
    dax: boolean;
    'disc-gran': number;
    'disk-seq': number;
    'disc-max': number;
    'disc-zero': boolean;
    fsavail?: number | null;
    fsroots: (string | null)[];
    fssize?: number | null;
    fstype?: string | null;
    fsused?: number | null;
    'fsuse%'?: string | null;
    fsver?: string | null;
    group: string;
    hctl?: string | null;
    hotplug: boolean;
    kname: string;
    label?: string | null;
    'log-sec': number;
    'maj:min': string;
    'min-io': number;
    mode: string;
    model?: string | null;
    mq: string;
    name: string;
    'opt-io': number;
    owner: string;
    partflags?: any | null;
    partlabel?: any | null;
    partn?: any | null;
    parttype?: any | null;
    parttypename?: any | null;
    partuuid?: any | null;
    path: string;
    'phy-sec': number;
    pkname?: any | null;
    pttype?: any | null;
    ptuuid?: any | null;
    ra: number;
    rand: boolean;
    rev?: string | null;
    rm: boolean;
    ro: boolean;
    rota: boolean;
    'rq-size': number;
    sched?: string | null;
    serial?: string | null;
    size: number;
    start?: any | null;
    state?: string | null;
    subsystems: string;
    mountpoint?: string | null;
    mountpoints: (string | null)[];
    tran?: string | null;
    type: string;
    uuid?: string | null;
    vendor?: string | null;
    wsame: number;
    wwn: string;
    zoned: string;
    'zone-sz': number;
    'zone-wgran': number;
    'zone-app': number;
    'zone-nr': number;
    'zone-omax': number;
    'zone-amax': number;
};

type DeviceStauts = {
    bytesRead: number;
    bytesWritten: number;
};

export type StorageIO = {
    bytesReadPerSec: number;
    bytesWrittenPerSec: number;
};

type PreviousStorageIO = DeviceStauts & {
    time: number;
};

type PreviousDetailedStorageIO = {
    devices: Map<string, DeviceStauts> | null;
    time: number;
};

type PidIO = {
    read: number;
    write: number;
    time: number;
};

type UsageDiskCache = {
    id: string;
    mountpoint: string;
    device: number;
    size: number;
    expiresAt: number;
};

type StorageDataSources = {
    storageUsage?: string;
    topProcesses?: string;
    storageIO?: string;
};

export default class StorageMonitor extends Monitor {
    //TODO: maybe make this configurable
    static get TOP_PROCESSES_LIMIT() {
        return 10;
    }

    // How long the main disk size and mountpoint are reused before running lsblk again
    static get USAGE_DISK_CACHE_SECONDS() {
        return 60;
    }

    private usageDiskCache?: UsageDiskCache;

    private topProcessesCache: TopProcessesCache;
    private diskChecks: Record<string, boolean>;
    private ignored: string[];
    private ignoredRegex!: RegExp | null;

    private updateMountpointCache: CancellableTaskManager<boolean>;

    private updateStorageUsageTask: CancellableTaskManager<boolean>;
    private updateTopProcessesTask: CancellableTaskManager<boolean>;
    private updateStorageIOTask: CancellableTaskManager<boolean>;
    private updateStorageInfoTask: CancellableTaskManager<boolean>;

    private updateStorageIOTopTask: ContinuousTaskManager;
    private storageIOTopStarting: boolean = false;

    private previousStorageIO!: PreviousStorageIO;
    private previousDetailedStorageIO!: PreviousDetailedStorageIO;
    private previousPidsIO!: Map<number, PidIO>;

    private dataSources!: StorageDataSources;

    private disksCache: Map<string, DiskInfo>;
    private missingDisk?: { id: string; expiresAt: number };

    constructor() {
        super('Storage Monitor');

        this.disksCache = new Map();
        this.topProcessesCache = new TopProcessesCache(this.updateFrequency);

        this.diskChecks = {};

        // Setup tasks
        this.updateMountpointCache = new CancellableTaskManager();

        this.updateStorageUsageTask = new CancellableTaskManager();
        this.updateTopProcessesTask = new CancellableTaskManager();
        this.updateStorageIOTask = new CancellableTaskManager();
        this.updateStorageInfoTask = new CancellableTaskManager();

        this.updateStorageIOTopTask = new ContinuousTaskManager();
        this.updateStorageIOTopTask.listen(this, this.updateStorageIOTop.bind(this));

        this.checkMainDiskAsync().catch(e => {
            Utils.error('Error checking main disk', e);
        });

        this.reset();
        this.dataSourcesInit();

        const enabled = Config.get_boolean('storage-header-show');
        if(enabled) this.start();

        Config.connect(this, 'changed::storage-header-show', () => {
            if(Config.get_boolean('storage-header-show')) this.start();
            else this.stop();
        });

        Config.connect(this, 'changed::storage-update', this.restart.bind(this));

        // Manually ignored devices
        this.ignored = Config.get_json('storage-ignored');
        if(this.ignored === null || !Array.isArray(this.ignored)) this.ignored = [];
        Config.connect(this, 'changed::storage-ignored', () => {
            this.reset();

            this.ignored = Config.get_json('storage-ignored');
            if(this.ignored === null || !Array.isArray(this.ignored)) this.ignored = [];
        });

        // Regex ignored devices
        const updateIgnoredRegex = () => {
            const regex = Config.get_string('storage-ignored-regex');
            try {
                if(regex === null || regex === '') this.ignoredRegex = null;
                else this.ignoredRegex = new RegExp(`^${regex}$`, 'i');
            } catch(e) {
                this.ignoredRegex = null;
            }
        };

        Config.connect(this, 'changed::storage-ignored-regex', () => {
            this.reset();
            updateIgnoredRegex();
        });
        updateIgnoredRegex();
    }

    get updateFrequency() {
        return Config.get_double('storage-update');
    }

    reset() {
        this.previousStorageIO = {
            bytesRead: -1,
            bytesWritten: -1,
            time: -1,
        };

        this.previousDetailedStorageIO = {
            devices: null,
            time: -1,
        };

        this.topProcessesCache?.reset();
        this.previousPidsIO = new Map();

        this.updateMountpointCache?.cancel();

        this.updateStorageUsageTask?.cancel();
        this.updateTopProcessesTask?.cancel();
        this.updateStorageIOTask?.cancel();
        this.updateStorageInfoTask?.cancel();

        this.disksCache?.clear();
        this.missingDisk = undefined;
        this.usageDiskCache = undefined;
    }

    async checkMainDiskAsync(disks?: Map<string, DiskInfo>): Promise<string | null> {
        let storageMain = Config.get_string('storage-main');
        const diskList = disks ?? (await Utils.listDisksAsync());
        if(!storageMain || storageMain === '[default]' || !diskList.has(storageMain)) {
            const defaultId = Utils.findDefaultDisk(diskList);
            if(defaultId !== null) {
                const currentStorageMain = Config.get_string('storage-main');
                if(
                    !currentStorageMain ||
                    currentStorageMain === '[default]' ||
                    !diskList.has(currentStorageMain)
                ) {
                    Config.set('storage-main', defaultId, 'string');
                }
                storageMain = defaultId;
            }
        }
        return storageMain;
    }

    override stop() {
        super.stop();
        this.stopIOTop();
        this.reset();
    }

    async startIOTop() {
        if((this.updateStorageIOTopTask?.isRunning ?? false) || this.storageIOTopStarting) {
            return;
        }

        this.storageIOTopStarting = true;
        try {
            const pkexecPath = await Utils.getPkexecPathAsync();
            if(pkexecPath === false) {
                Utils.error('pkexec not found');
                return;
            }

            const iotopPath = await Utils.getIotopPathAsync();
            if(iotopPath === false) {
                Utils.error('iotop not found');
                return;
            }

            if(this.updateStorageIOTopTask?.isRunning ?? false) return;

            const interval = Math.max(1, Math.min(Math.round(this.updateFrequency), 15));
            const num = Math.max(1, Math.round(60 / interval));

            const command = `${pkexecPath}pkexec ${iotopPath}iotop -bPokq -d ${interval} -n ${num}`;
            this.updateStorageIOTopTask.start(command, {
                flush: { idle: 100 },
            });
        } finally {
            this.storageIOTopStarting = false;
        }
    }

    stopIOTop() {
        this.storageIOTopStarting = false;
        if(this.updateStorageIOTopTask?.isRunning) {
            this.updateStorageIOTopTask.stop();
        }
    }

    dataSourcesInit() {
        this.dataSources = {
            storageUsage: Config.get_string('storage-source-storage-usage') ?? undefined,
            topProcesses: Config.get_string('storage-source-top-processes') ?? undefined,
            storageIO: Config.get_string('storage-source-storage-io') ?? undefined,
        };

        Config.connect(this, 'changed::storage-source-storage-usage', () => {
            this.dataSources.storageUsage =
                Config.get_string('storage-source-storage-usage') ?? undefined;
            this.disksCache.clear();
            this.resetUsageHistory('storageUsage');
        });

        Config.connect(this, 'changed::storage-source-top-processes', () => {
            this.dataSources.topProcesses =
                Config.get_string('storage-source-top-processes') ?? undefined;
            this.updateTopProcessesTask.cancel();
            this.topProcessesCache.reset();
            this.previousPidsIO = new Map();
            this.resetUsageHistory('topProcesses');
        });

        Config.connect(this, 'changed::storage-source-storage-io', () => {
            this.dataSources.storageIO =
                Config.get_string('storage-source-storage-io') ?? undefined;
            this.disksCache.clear();
            this.previousStorageIO = {
                bytesRead: -1,
                bytesWritten: -1,
                time: -1,
            };
            this.previousDetailedStorageIO = {
                devices: null,
                time: -1,
            };
            this.resetUsageHistory('storageIO');
            this.resetUsageHistory('detailedStorageIO');
        });
    }

    override stopListeningFor(key: string) {
        super.stopListeningFor(key);

        if(key === 'topProcesses') {
            this.previousPidsIO = new Map();
        }
        if(key === 'storageIO') {
            this.previousStorageIO = {
                bytesRead: -1,
                bytesWritten: -1,
                time: -1,
            };
        }
        if(key === 'detailedStorageIO') {
            this.previousDetailedStorageIO.devices = null;
            this.previousDetailedStorageIO.time = -1;
        }
    }

    update(): boolean {
        Utils.verbose('Updating Storage Monitor');

        const enabled = Config.get_boolean('storage-header-show');
        if(enabled) {
            this.runUpdate('storageUsage');

            // Only GTop supports for now
            if(Utils.GTop) {
                if(this.isListeningFor('topProcesses')) this.runUpdate('topProcesses');
                else this.topProcessesCache.updateNotSeen([]);
            }

            const detailed = this.isListeningFor('detailedStorageIO');
            const procDiskstats = new PromiseValueHolderStore<string[]>(
                this.getProcDiskStatsAsync.bind(this)
            );
            this.runUpdate('updateStorageIO', detailed, procDiskstats);
        }
        return true;
    }

    override requestUpdate(key: string) {
        if(key === 'storageUsage') {
            this.runUpdate('storageUsage');
        } else if(key === 'storageIO' || key === 'detailedStorageIO') {
            const procDiskstats = new PromiseValueHolderStore<string[]>(
                this.getProcDiskStatsAsync.bind(this)
            );
            const detailed = key === 'detailedStorageIO';

            this.runUpdate('updateStorageIO', detailed, procDiskstats);
            if(detailed) super.requestUpdate('storageIO'); // override also the storageIO update
        } else if(key === 'topProcesses') {
            if(!this.updateTopProcessesTask.isRunning && Utils.GTop)
                // Only GTop supports for now
                this.runUpdate('topProcesses');
            return; // Don't push to the queue
        } else if(key === 'storageInfo') {
            if(!this.updateStorageInfoTask.isRunning) this.runUpdate('storageInfo');
            return; // single value, no queue
        }
        super.requestUpdate(key);
    }

    runUpdate(key: string, ...params: any[]) {
        if(key === 'storageUsage') {
            let run;
            if(this.dataSources.storageUsage === 'GTop')
                run = this.updateStorageUsageGTop.bind(this, ...params);
            else if(this.dataSources.storageUsage === 'proc')
                run = this.updateStorageUsageProc.bind(this, ...params);
            else run = this.updateStorageUsageAuto.bind(this, ...params);

            this.runTask({
                key,
                task: this.updateStorageUsageTask,
                run,
                callback: this.notify.bind(this, 'storageUsage'),
            });
            return;
        }
        if(key === 'topProcesses') {
            let run;
            if(this.dataSources.topProcesses === 'GTop')
                run = this.updateTopProcessesGTop.bind(this, ...params);
            else run = this.updateTopProcessesAuto.bind(this, ...params);

            this.runTask({
                key,
                task: this.updateTopProcessesTask,
                run,
                callback: this.notify.bind(this, 'topProcesses'),
            });
            return;
        }
        if(key === 'updateStorageIO') {
            const detailed = params[0];
            const callback = () => {
                this.notify('storageIO');
                if(detailed) this.notify('detailedStorageIO');
            };

            let run;

            if(this.dataSources.storageIO === 'proc')
                run = this.updateStorageIOProc.bind(this, ...params);
            else run = this.updateStorageIOAuto.bind(this, ...params);

            this.runTask({
                key,
                task: this.updateStorageIOTask,
                run,
                callback,
            });
            return;
        }
        if(key === 'storageInfo') {
            this.runTask({
                key,
                task: this.updateStorageInfoTask,
                run: this.updateStorageInfo.bind(this, ...params),
                callback: this.notify.bind(this, 'storageInfo'),
            });
            return;
        }
    }

    getProcDiskStatsAsync(): PromiseValueHolder<string[]> {
        return new PromiseValueHolder(
            new Promise((resolve, reject) => {
                Utils.readFileAsync('/proc/diskstats')
                    .then(fileContent => {
                        resolve(fileContent.split('\n'));
                    })
                    .catch(e => {
                        reject(e);
                    });
            })
        );
    }

    updateStorageUsageAuto(): Promise<boolean> {
        if(Utils.GTop) return this.updateStorageUsageGTop();
        return this.updateStorageUsageProc();
    }

    async updateStorageUsageProc(): Promise<boolean> {
        let mainDisk = Config.get_string('storage-main');
        if(await this.updateStorageUsageCached(mainDisk)) return true;

        const disks = await Utils.listDisksAsync(this.updateStorageUsageTask);

        try {
            if(!mainDisk || mainDisk === '[default]')
                mainDisk = await this.checkMainDiskAsync(disks);

            let disk = disks.get(mainDisk || '');
            if(!disk) {
                mainDisk = await this.checkMainDiskAsync(disks);
                disk = disks.get(mainDisk || '');
            }

            if(!disk || !disk.path) return false;

            const path = GLib.shell_quote(disk.path);
            const lsblkPath = await Utils.getLsblkPathAsync();
            if(lsblkPath === false) return false;
            const result = await Utils.runAsyncCommand(
                `${lsblkPath}lsblk -Jb -o ID,SIZE,FSUSE% ${path}`,
                this.updateStorageUsageTask
            );

            if(result) {
                const json = JSON.parse(result);

                if(json.blockdevices && json.blockdevices.length > 0) {
                    const usage = parseInt(json.blockdevices[0]['fsuse%'], 10);
                    const size = json.blockdevices[0]['size'];

                    // Not mounted: the usage is unknown
                    if(isNaN(usage)) return false;

                    this.pushDiskUsage(size, usage);
                    await this.cacheUsageDisk(mainDisk!, disk, size);
                    return true;
                }
            }
        } catch(e: any) {
            Utils.error('Error updating storage usage', e);
        }
        return false;
    }

    private pushDiskUsage(size: number, usage: number) {
        this.pushUsageHistory('storageUsage', {
            size: size,
            used: Math.round((size * usage) / 100),
            free: Math.round((size * (100 - usage)) / 100),
            usePercentage: usage,
        });
    }

    /**
     * Reads the usage of the cached main disk without running any process.
     * Returns false when lsblk has to be run again.
     */
    private async updateStorageUsageCached(mainDisk: string | null): Promise<boolean> {
        const cache = this.usageDiskCache;
        if(!cache || cache.id !== mainDisk || GLib.get_monotonic_time() > cache.expiresAt)
            return false;

        try {
            // The device number of the mountpoint changes when the disk is unmounted
            if((await this.getDeviceNumberAsync(cache.mountpoint)) !== cache.device) return false;

            const info = await this.getFilesystemInfoAsync(cache.mountpoint);
            const total = info.get_attribute_uint64('filesystem::size');
            if(!total) return false;

            const used = info.get_attribute_uint64('filesystem::used');
            this.pushDiskUsage(cache.size, Math.round((used * 100) / total));
            return true;
        } catch(e: any) {
            return false;
        }
    }

    private async cacheUsageDisk(id: string, disk: DiskInfo, size: number) {
        this.usageDiskCache = undefined;

        // Unmounted and swap devices have no filesystem to query
        const mountpoint = disk.mountpoints?.find(m => m?.startsWith('/'));
        if(!mountpoint) return;

        try {
            this.usageDiskCache = {
                id,
                mountpoint,
                device: await this.getDeviceNumberAsync(mountpoint),
                size,
                expiresAt:
                    GLib.get_monotonic_time() + StorageMonitor.USAGE_DISK_CACHE_SECONDS * 1000000,
            };
        } catch(e: any) {
            /* EMPTY */
        }
    }

    private getDeviceNumberAsync(path: string): Promise<number> {
        return new Promise((resolve, reject) => {
            Gio.File.new_for_path(path).query_info_async(
                'unix::device',
                Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_DEFAULT,
                null,
                (file, res) => {
                    try {
                        resolve(file!.query_info_finish(res).get_attribute_uint32('unix::device'));
                    } catch(e) {
                        reject(e);
                    }
                }
            );
        });
    }

    private getFilesystemInfoAsync(path: string): Promise<Gio.FileInfo> {
        return new Promise((resolve, reject) => {
            Gio.File.new_for_path(path).query_filesystem_info_async(
                'filesystem::size,filesystem::used',
                GLib.PRIORITY_DEFAULT,
                null,
                (file, res) => {
                    try {
                        resolve(file!.query_filesystem_info_finish(res));
                    } catch(e) {
                        reject(e);
                    }
                }
            );
        });
    }

    async updateStorageUsageGTop(): Promise<boolean> {
        const GTop = Utils.GTop;
        if(!GTop) return false;

        let mainDisk = Config.get_string('storage-main');
        try {
            if(!mainDisk || mainDisk === '[default]') mainDisk = await this.checkMainDiskAsync();
            if(!mainDisk) return false;

            const disk = await this.getCachedDisk(mainDisk);
            // Unmounted and swap devices have no filesystem to query
            const mountpoints = disk?.mountpoints?.filter(m => m?.startsWith('/')) ?? [];

            const buf = new GTop.glibtop_fsusage();
            for(const mountpoint of mountpoints) {
                GTop.glibtop_get_fsusage(buf, mountpoint);
                if(buf.blocks !== 0) break;
            }

            if(buf.blocks === 0) return false;

            const size = buf.blocks * buf.block_size;
            const free = buf.bfree * buf.block_size;

            this.pushUsageHistory('storageUsage', {
                size: size,
                used: size - free,
                free: free,
                usePercentage: Math.round(((size - free) / size) * 100),
            });
            return true;
        } catch(e: any) {
            /* EMPTY */
        }
        return false;
    }

    /**
     * This function is Sync but it caches the result
     */
    isDisk(deviceName: string): boolean {
        if(this.diskChecks[deviceName] !== undefined) return this.diskChecks[deviceName];

        try {
            const path = `/sys/block/${deviceName}`;
            const fileType = GLib.file_test(path, GLib.FileTest.IS_DIR);
            this.diskChecks[deviceName] = fileType;
            return fileType;
        } catch(e) {
            return false;
        }
    }

    updateStorageIOAuto(
        detailed: boolean,
        procDiskstats: PromiseValueHolder<string[]>
    ): Promise<boolean> {
        /**!
         * GTop cannot be used until it's fixed:
         * - reading the mountpoints crashes the shell
         *   https://gitlab.gnome.org/GNOME/gjs/-/issues/601
         * - glibtop_get_fsusage is broken for NVMe disks
         *   https://gitlab.gnome.org/GNOME/libgtop/-/issues/43
         *   https://bugs.launchpad.net/ubuntu/+source/libgtop2/+bug/2025476
         **/
        return this.updateStorageIOProc(detailed, procDiskstats);
    }

    async updateStorageIOProc(
        detailed: boolean,
        procDiskstats: PromiseValueHolder<string[]>
    ): Promise<boolean> {
        const procDiskstatsValue = await procDiskstats.getValue();
        if(procDiskstatsValue.length < 1) return false;

        let bytesRead = 0;
        let bytesWritten = 0;

        let devices: Map<string, DeviceStauts> | null = null;
        if(detailed) devices = new Map();

        for(const device of procDiskstatsValue) {
            const fields = device.trim().split(/\s+/);
            if(fields.length < 10) continue;

            const deviceName = fields[2];

            if(deviceName.startsWith('loop')) continue;

            if(this.ignored.includes(deviceName)) continue;

            if(this.ignoredRegex !== null && this.ignoredRegex.test(deviceName)) continue;

            // These sectors are always 512 bytes long, whatever the size of the device's own
            const deviceBytesRead = parseInt(fields[5], 10) * 512;
            const deviceBytesWritten = parseInt(fields[9], 10) * 512;

            devices?.set(deviceName, {
                bytesRead: deviceBytesRead,
                bytesWritten: deviceBytesWritten,
            });

            // Partitions, device mapper (LUKS, LVM) and RAID devices are backed by other
            // disks, where their traffic is already counted. zram is backed by the memory
            if(this.isDisk(deviceName) && !/^(dm-|md|zram)\d/.test(deviceName)) {
                bytesRead += deviceBytesRead;
                bytesWritten += deviceBytesWritten;
            }
        }

        const now = GLib.get_monotonic_time();

        if(detailed) {
            if(
                this.previousDetailedStorageIO.devices === null ||
                this.previousDetailedStorageIO.time === -1
            ) {
                this.previousDetailedStorageIO.devices = devices;
                this.previousDetailedStorageIO.time = now;
            }
        }

        if(
            this.previousStorageIO.bytesRead === -1 ||
            this.previousStorageIO.bytesWritten === -1 ||
            this.previousStorageIO.time === -1
        ) {
            this.previousStorageIO.bytesRead = bytesRead;
            this.previousStorageIO.bytesWritten = bytesWritten;
            this.previousStorageIO.time = now;
            return false;
        }

        {
            const interval = (now - this.previousStorageIO.time) / 1000000;
            // The totals drop when a device is removed
            const bytesReadPerSec = Math.max(
                0,
                Math.round((bytesRead - this.previousStorageIO.bytesRead) / interval)
            );
            const bytesWrittenPerSec = Math.max(
                0,
                Math.round((bytesWritten - this.previousStorageIO.bytesWritten) / interval)
            );
            const totalBytesRead = bytesRead;
            const totalBytesWritten = bytesWritten;

            this.previousStorageIO.bytesRead = bytesRead;
            this.previousStorageIO.bytesWritten = bytesWritten;
            this.previousStorageIO.time = now;

            this.pushUsageHistory('storageIO', {
                bytesReadPerSec,
                bytesWrittenPerSec,
                totalBytesRead,
                totalBytesWritten,
            });
        }

        if(detailed && devices !== null) {
            if(this.previousDetailedStorageIO.time === now) return false;
            if(this.previousDetailedStorageIO.devices === null) return false;

            const finalData = new Map();

            const interval = (now - this.previousDetailedStorageIO.time) / 1000000;

            for(const [
                deviceName,
                { bytesRead: deviceBytesRead, bytesWritten: deviceBytesWritten },
            ] of devices) {
                const previousData = this.previousDetailedStorageIO.devices.get(deviceName);
                if(previousData) {
                    const bytesReadPerSec = Math.max(
                        0,
                        Math.round((deviceBytesRead - previousData.bytesRead) / interval)
                    );
                    const bytesWrittenPerSec = Math.max(
                        0,
                        Math.round((deviceBytesWritten - previousData.bytesWritten) / interval)
                    );
                    const totalBytesRead = deviceBytesRead;
                    const totalBytesWritten = deviceBytesWritten;
                    finalData.set(deviceName, {
                        bytesReadPerSec,
                        bytesWrittenPerSec,
                        totalBytesRead,
                        totalBytesWritten,
                    });
                }
            }

            this.previousDetailedStorageIO.devices = devices;
            this.previousDetailedStorageIO.time = now;
            this.pushUsageHistory('detailedStorageIO', finalData);
        }
        return true;
    }

    updateTopProcessesAuto(): Promise<boolean> {
        if(Utils.GTop) return this.updateTopProcessesGTop();
        return Promise.resolve(false);
    }

    async updateTopProcessesGTop(): Promise<boolean> {
        const GTop = Utils.GTop;
        if(!GTop) return false;

        const buf = new GTop.glibtop_proclist();
        const pids = GTop.glibtop_get_proclist(buf, GTop.GLIBTOP_KERN_PROC_ALL, 0); // GLIBTOP_EXCLUDE_IDLE
        pids.length = buf.number;

        const topProcesses = [];
        const seenPids = [];

        const io = new GTop.glibtop_proc_io();
        let procState = null;
        let argSize = null;

        for(const pid of pids) {
            seenPids.push(pid);

            let process = this.topProcessesCache.getProcess(pid);
            if(!process) {
                if(!argSize) argSize = new GTop.glibtop_proc_args();
                let cmd = GTop.glibtop_get_proc_args(argSize, pid, 0);

                if(!cmd) {
                    if(!procState) procState = new GTop.glibtop_proc_state();
                    GTop.glibtop_get_proc_state(procState, pid);
                    if(procState && procState.cmd) {
                        let str = '';
                        for(let i = 0; i < procState.cmd.length; i++) {
                            if(procState.cmd[i] === 0) break;
                            str += String.fromCharCode(procState.cmd[i]);
                        }
                        cmd = str ? `[${str}]` : cmd;
                    }
                }

                if(!cmd) {
                    continue;
                }

                process = {
                    pid: pid,
                    exec: Utils.extractCommandName(cmd),
                    cmd: cmd,
                    notSeen: 0,
                };
                this.topProcessesCache.setProcess(process);
            }

            GTop.glibtop_get_proc_io(io, pid);
            const currentRead = io.disk_rbytes;
            const currentWrite = io.disk_wbytes;

            const now = GLib.get_monotonic_time();
            const previous = this.previousPidsIO.get(pid);
            this.previousPidsIO.set(pid, {
                read: currentRead,
                write: currentWrite,
                time: now,
            });

            if(!previous) continue;

            const { read: previousRead, write: previousWrite, time: previousTime } = previous;

            const elapsed = (now - previousTime) / 1000000;
            if(elapsed <= 0) continue;

            const read = Math.round((currentRead - previousRead) / elapsed);
            const write = Math.round((currentWrite - previousWrite) / elapsed);
            if(read + write === 0) continue;

            topProcesses.push({ process, read, write });
        }

        topProcesses.sort((a, b) => b.read + b.write - (a.read + a.write));
        topProcesses.splice(StorageMonitor.TOP_PROCESSES_LIMIT);

        const seen = new Set(seenPids);
        for(const pid of this.previousPidsIO.keys()) {
            if(!seen.has(pid)) this.previousPidsIO.delete(pid);
        }

        this.topProcessesCache.updateNotSeen(seenPids);
        this.setUsageValue('topProcesses', topProcesses);
        return true;
    }

    async updateStorageIOTop(data: ContinuousTaskManagerData) {
        if(data.exit) {
            this.notify('topProcessesIOTopStop');
            return;
        }

        if(!data.result) return;

        try {
            const output = data.result;

            const lines = output.split('\n');
            const topProcesses = [];

            // iotop-c prints the numbers in the user's locale, e.g. '270,79'
            const parseNumber = (value: string) => parseFloat(value.replace(',', '.'));

            for(const line of lines) {
                const fields = line.trim().split(/\s+/);
                if(fields.length < 9 || !Utils.isNumeric(fields[0])) {
                    continue;
                }

                // SWAPIN and IO are a value followed by '%' each, or a single '?unavailable?'
                // when the Python iotop finds no delay accounting
                let commandIndex;
                if(fields[7] === '?unavailable?') commandIndex = 8;
                else if(fields[8] === '%' && fields[10] === '%') commandIndex = 11;
                else continue;
                if(fields.length <= commandIndex) continue;

                const pid = parseInt(fields[0]);
                //const priority = parseInt(fields[1]);
                //const user = fields[2];
                const read = parseNumber(fields[3]) * 1024;
                //const readUnit = fields[4];
                const write = parseNumber(fields[5]) * 1024;
                //const writeUnit = fields[6];

                const command = fields.slice(commandIndex).join(' ');

                topProcesses.push({
                    process: {
                        pid,
                        exec: command.split(' ')[0],
                        cmd: command,
                    },
                    read,
                    write,
                });
            }

            topProcesses.sort((a, b) => b.read + b.write - (a.read + a.write));
            topProcesses.splice(StorageMonitor.TOP_PROCESSES_LIMIT);
            this.setUsageValue('topProcessesIOTop', topProcesses);
            this.notify('topProcessesIOTop', topProcesses);
        } catch(e: any) {
            Utils.error('Error updating storage IO top', e);
        }
    }

    async getCachedDisk(device: string): Promise<DiskInfo | undefined> {
        if(this.disksCache.has(device)) return this.disksCache.get(device);
        if(
            this.missingDisk?.id === device &&
            GLib.get_monotonic_time() < this.missingDisk.expiresAt
        )
            return undefined;

        const disks = await Utils.listDisksAsync(this.updateMountpointCache);

        const disk = disks.get(device);
        if(!disk?.mountpoints?.some(m => m?.startsWith('/'))) {
            // Unplugged or not mounted: look again later, but not at every update
            this.missingDisk = {
                id: device,
                expiresAt:
                    GLib.get_monotonic_time() + StorageMonitor.USAGE_DISK_CACHE_SECONDS * 1000000,
            };
            return undefined;
        }

        this.disksCache.set(device, disk);
        return disk;
    }

    async updateStorageInfo(): Promise<boolean> {
        try {
            const path = await Utils.getLsblkPathAsync();
            if(path === false) return false;
            const result = await Utils.runAsyncCommand(
                `${path}lsblk -JbO`,
                this.updateStorageInfoTask
            );

            const map = new Map<string, BlockDeviceData>();

            const blockToInfo = (data: any) => {
                const deviceInfo: BlockDeviceData = {} as BlockDeviceData;
                for(const key in data) {
                    if(Object.prototype.hasOwnProperty.call(data, key) && key !== 'children') {
                        (deviceInfo as any)[key] = data[key];
                    }
                }
                return deviceInfo;
            };

            if(result) {
                const json = JSON.parse(result);

                // Any depth: e.g. disk -> partition -> LUKS -> LVM
                const addDevices = (blockdevices: any[], parent?: BlockDeviceData) => {
                    for(const device of blockdevices) {
                        const deviceInfo = blockToInfo(device);
                        if(parent) deviceInfo.parent = parent;
                        map.set(device.id, deviceInfo);
                        addDevices(device.children ?? [], deviceInfo);
                    }
                };
                addDevices(json.blockdevices ?? []);

                this.setUsageValue('storageInfo', map);
                return true;
            }
        } catch(e: any) {
            Utils.error('Error updating storage info', e);
        }
        return false;
    }

    override destroy() {
        this.stop();
        Config.clear(this);

        this.updateMountpointCache?.cancel();
        this.updateMountpointCache = undefined as any;

        this.updateStorageUsageTask?.cancel();
        this.updateStorageUsageTask = undefined as any;

        this.updateTopProcessesTask?.cancel();
        this.updateTopProcessesTask = undefined as any;

        this.updateStorageIOTask?.cancel();
        this.updateStorageIOTask = undefined as any;

        this.updateStorageInfoTask?.cancel();
        this.updateStorageInfoTask = undefined as any;

        this.updateStorageIOTopTask?.destroy();
        this.updateStorageIOTopTask = undefined as any;

        this.previousStorageIO = undefined as any;
        this.previousDetailedStorageIO = undefined as any;
        this.previousPidsIO = undefined as any;

        this.topProcessesCache?.reset();
        this.topProcessesCache = undefined as any;

        this.disksCache = undefined as any;
        this.diskChecks = undefined as any;

        super.destroy();
    }
}
