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

import { parseSysfsNumber } from './intelGpuUtils.js';

/** Raw contents of the amdgpu attributes: an empty string for those the device lacks */
export type AmdSysfsReadings = {
    busy: string;
    memoryBusy: string;
    vramUsed: string;
    vramTotal: string;
    gttUsed: string;
    gttTotal: string;
    temperature: string;
    power: string;
    voltage: string;
    fan: string;
    gpuClock: string;
    memoryClock: string;
};

export type AmdSysfsSensor = {
    category: string;
    name: string;
    value: number;
    unit: string;
    priority: 'MAX' | 'HIGH' | 'MEDIUM' | 'NONE';
};

export type AmdSysfsData = {
    activity: { GFX?: number; pipes: { name: string; percent: number }[] };
    vram: {
        percent?: number;
        total?: number;
        used?: number;
        pipes: { name: string; percent: number; used: number; total: number }[];
    };
    sensors: AmdSysfsSensor[];
};

/**
 * What the amdgpu driver reports in sysfs: the load and memory shown in the panel.
 * The hwmon units are millidegrees, microwatts, millivolts, RPM and Hz.
 */
export function amdSysfsData(readings: AmdSysfsReadings): AmdSysfsData {
    const data: AmdSysfsData = { activity: { pipes: [] }, vram: { pipes: [] }, sensors: [] };

    const busy = parseSysfsNumber(readings.busy);
    if(busy != null) {
        data.activity.GFX = Math.min(busy, 100);
        data.activity.pipes.push({ name: 'GFX', percent: data.activity.GFX });
    }
    const memoryBusy = parseSysfsNumber(readings.memoryBusy);
    if(memoryBusy != null)
        data.activity.pipes.push({ name: 'Memory', percent: Math.min(memoryBusy, 100) });

    const vramUsed = parseSysfsNumber(readings.vramUsed);
    const vramTotal = parseSysfsNumber(readings.vramTotal);
    if(vramUsed != null && vramTotal) {
        data.vram.used = vramUsed;
        data.vram.total = vramTotal;
        data.vram.percent = (vramUsed / vramTotal) * 100;
        data.vram.pipes.push({
            name: 'VRAM',
            percent: data.vram.percent,
            used: vramUsed,
            total: vramTotal,
        });
    }
    const gttUsed = parseSysfsNumber(readings.gttUsed);
    const gttTotal = parseSysfsNumber(readings.gttTotal);
    if(gttUsed != null && gttTotal)
        data.vram.pipes.push({
            name: 'GTT',
            percent: (gttUsed / gttTotal) * 100,
            used: gttUsed,
            total: gttTotal,
        });

    const addSensor = (
        raw: string,
        divider: number,
        category: string,
        name: string,
        unit: string,
        priority: AmdSysfsSensor['priority'] = 'NONE'
    ) => {
        const value = parseSysfsNumber(raw);
        if(value == null) return;
        data.sensors.push({ category, name, value: value / divider, unit, priority });
    };

    addSensor(readings.gpuClock, 1000000, 'Clocks', 'GPU Clock', 'MHz', 'MAX');
    addSensor(readings.memoryClock, 1000000, 'Clocks', 'Memory Clock', 'MHz');
    addSensor(readings.power, 1000000, 'Power', 'GFX Power', 'W', 'HIGH');
    // APUs report 0 mV: the voltage isn't exposed
    if(parseSysfsNumber(readings.voltage))
        addSensor(readings.voltage, 1000, 'Power', 'VDDGFX', 'V');
    addSensor(readings.fan, 1, 'Fan Speed', 'Fan', 'RPM', 'MEDIUM');
    addSensor(readings.temperature, 1000, 'Temperature', 'Edge Temperature', 'C');

    return data;
}

/** What a sysfs reading and an amdgpu_top sample have in common */
type AmdLoad = {
    activity: { GFX?: number; pipes: unknown[] };
    vram: { percent?: number; total?: number; used?: number; pipes: unknown[] };
};

/**
 * Adds to a sysfs reading what only amdgpu_top reports. Load and memory stay those of
 * sysfs, so the panel doesn't jump when amdgpu_top starts and stops with the menu.
 */
export function mergeAmdDetails<T extends AmdLoad>(reading: T, details: T | undefined): T {
    if(!details) return reading;
    return {
        ...details,
        activity: { ...details.activity, GFX: reading.activity.GFX ?? details.activity.GFX },
        vram: {
            ...details.vram,
            percent: reading.vram.percent ?? details.vram.percent,
            total: reading.vram.total ?? details.vram.total,
            used: reading.vram.used ?? details.vram.used,
        },
    };
}
