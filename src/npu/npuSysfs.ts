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
 * Helpers of the NPUs that publish their telemetry as plain sysfs attributes
 * (Intel: Documentation/ABI/testing/sysfs-driver-ivpu)
 */

/**
 * Load from two readings of a "time spent busy" counter, both in microseconds.
 * null when there is no previous reading or the counter restarted
 */
export function busyTimeLoad(
    previousBusy: number | undefined,
    busy: number,
    elapsed: number
): number | null {
    if(previousBusy === undefined || elapsed <= 0 || busy < previousBusy) return null;
    return Math.min(100, ((busy - previousBusy) / elapsed) * 100);
}

/** The driver bound to a device, from its uevent attribute */
export function ueventDriver(uevent: string): string | null {
    return /^DRIVER=(.+)$/m.exec(uevent)?.[1] ?? null;
}
