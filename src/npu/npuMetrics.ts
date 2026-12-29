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

/**
 * Decoder of the binary `gpu_metrics` sysfs attribute of amdgpu, limited to the NPU (IPU)
 * fields of `struct gpu_metrics_v3_0` (drivers/gpu/drm/amd/include/kgd_pp_interface.h)
 */

export type NpuUsage = {
    /** average load of the NPU columns, 0..100 */
    total: number;
    /** load of each NPU column, 0..100 */
    columns: number[];
    /** mW */
    power: number | null;
    /** MHz */
    clock: number | null;
    /** MHz */
    mpClock: number | null;
    /** MB/s */
    reads: number | null;
    /** MB/s */
    writes: number | null;
    /** bytes, only reported by some drivers */
    memory: number | null;
    /** MHz, only reported by some drivers */
    maxClock: number | null;
};

const METRICS_SIZE = 264;
const FORMAT_REVISION = 3;
const CONTENT_REVISION = 0;

const OFFSET = {
    ipuActivity: 46,
    ipuReads: 98,
    ipuWrites: 100,
    ipuPower: 116,
    ipuClock: 180,
    mpipuClock: 188,
};
const IPU_COLUMNS = 8;

/** value used by the driver for the fields it doesn't fill */
const UNSUPPORTED = 0xffff;

export function isGpuMetricsSupported(data: Uint8Array): boolean {
    if(!data || data.length < METRICS_SIZE) return false;

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return (
        view.getUint16(0, true) >= METRICS_SIZE &&
        view.getUint8(2) === FORMAT_REVISION &&
        view.getUint8(3) === CONTENT_REVISION
    );
}

export function parseGpuMetrics(data: Uint8Array): NpuUsage | null {
    if(!isGpuMetricsSupported(data)) return null;

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const read = (offset: number): number | null => {
        const value = view.getUint16(offset, true);
        return value === UNSUPPORTED ? null : value;
    };

    const columns: number[] = [];
    for(let i = 0; i < IPU_COLUMNS; i++) {
        const value = read(OFFSET.ipuActivity + i * 2);
        if(value !== null && value <= 100) columns.push(value);
    }
    if(columns.length === 0) return null;

    return {
        total: columns.reduce((a, b) => a + b, 0) / columns.length,
        columns,
        power: read(OFFSET.ipuPower),
        clock: read(OFFSET.ipuClock),
        mpClock: read(OFFSET.mpipuClock),
        reads: read(OFFSET.ipuReads),
        writes: read(OFFSET.ipuWrites),
        memory: null,
        maxClock: null,
    };
}
