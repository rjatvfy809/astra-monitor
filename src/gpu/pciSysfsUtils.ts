/*!
 * Copyright (C) 2023 Lju
 *
 * This file is part of Astra Monitor extension for GNOME Shell.
 * [https://github.com/AstraExt/astra-monitor]
 *
 * Astra Monitor is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * Astra Monitor is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with Astra Monitor. If not, see <http://www.gnu.org/licenses/>.
 */

// GPU list read from sysfs, for systems without a usable lspci

import type { GpuInfo } from '../utils/utils.js';

export const PCI_IDS_PATHS = [
    '/usr/share/hwdata/pci.ids',
    '/usr/share/misc/pci.ids',
    '/usr/share/pci.ids',
];

export type PciSysfsDevice = {
    address: string;
    class: string;
    vendor: string;
    device: string;
    uevent: string;
};

// VGA compatible, 3D and other display controllers
export function isDisplayPciClass(pciClass: string): boolean {
    return /^0x03(00|02|80)/.test(pciClass.trim());
}

export function parsePciId(value: string): string {
    return value.trim().toLowerCase().replace(/^0x/, '');
}

export function parsePciIds(
    content: string,
    vendorId: string,
    productId: string
): { vendor?: string; model?: string } {
    const start = new RegExp(`^${vendorId}\\s+(.+)$`, 'm').exec(content);
    if(!start) return {};

    const vendor = start[1].trim();
    const lines = content.slice(start.index).split('\n');
    for(let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if(line.startsWith('#') || line === '') continue;
        // the next vendor starts here
        if(!line.startsWith('\t')) break;
        if(line.startsWith(`\t${productId} `)) {
            return { vendor, model: line.slice(productId.length + 1).trim() };
        }
    }
    return { vendor };
}

export function sysfsGpuInfo(device: PciSysfsDevice, pciIds: string): GpuInfo | null {
    if(!isDisplayPciClass(device.class)) return null;

    // 0000:63:00.0
    const match = /^([0-9a-f]+:[0-9a-f]{2}):([0-9a-f]{2})\.([0-9a-f])$/i.exec(device.address);
    if(!match) return null;

    const vendorId = parsePciId(device.vendor);
    const productId = parsePciId(device.device);
    if(!vendorId || !productId) return null;

    const names = parsePciIds(pciIds, vendorId, productId);
    const name = `${names.vendor ?? `Vendor ${vendorId}`} ${names.model ?? `Device ${productId}`}`;

    const gpu: GpuInfo = {
        domain: match[1],
        bus: match[2],
        slot: match[3],
        vendor: name,
        model: name,
        vendorId,
        productId,
    };

    const driver = /^DRIVER=(.+)$/m.exec(device.uevent);
    if(driver) gpu.drivers = [driver[1].trim()];

    return gpu;
}
