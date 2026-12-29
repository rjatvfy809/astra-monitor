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

// Network interfaces and routes read from sysfs and procfs, for systems
// where 'ip' is missing or can't output JSON (busybox)

import type { InterfaceInfo, RouteInfo } from '../utils/utils.js';

export type AddrInfo = NonNullable<InterfaceInfo['addr_info']>;

export type SysfsNetworkAttributes = {
    ifindex: string;
    flags: string;
    mtu: string;
    operstate: string;
    address: string;
    broadcast: string;
    type: string;
    carrier: string;
    speed: string;
    duplex: string;
};

// linux/if.h
const IFF_FLAGS: [number, string][] = [
    [0x1, 'UP'],
    [0x2, 'BROADCAST'],
    [0x8, 'LOOPBACK'],
    [0x10, 'POINTOPOINT'],
    [0x80, 'NOARP'],
    [0x1000, 'MULTICAST'],
];

// linux/if_arp.h
const LINK_TYPES: { [key: number]: string } = {
    1: 'ether',
    32: 'infiniband',
    512: 'ppp',
    768: 'ipip',
    769: 'tunnel6',
    772: 'loopback',
    776: 'sit',
    778: 'gre',
    65534: 'none',
};

export function sysfsInterface(
    name: string,
    attributes: SysfsNetworkAttributes,
    addrInfo?: AddrInfo
): InterfaceInfo | null {
    const ifindex = parseInt(attributes.ifindex, 10);
    if(name === 'lo' || isNaN(ifindex)) return null;

    const bits = parseInt(attributes.flags, 16) || 0;
    const flags = IFF_FLAGS.filter(([bit]) => bits & bit).map(([, flag]) => flag);
    if(flags.includes('LOOPBACK')) return null;
    if(attributes.carrier.trim() === '1') flags.push('LOWER_UP');

    const device: InterfaceInfo = { name, flags, ifindex };

    const mtu = parseInt(attributes.mtu, 10);
    if(mtu > 0) device.mtu = mtu;
    const operstate = attributes.operstate.trim();
    if(operstate) device.operstate = operstate.toUpperCase();
    const linkType = LINK_TYPES[parseInt(attributes.type, 10)];
    if(linkType) device.link_type = linkType;
    if(attributes.address.trim()) device.address = attributes.address.trim();
    if(attributes.broadcast.trim()) device.broadcast = attributes.broadcast.trim();
    const speed = parseInt(attributes.speed, 10);
    if(speed > 0) device.speed = speed;
    if(attributes.duplex.trim()) device.duplex = attributes.duplex.trim();
    if(addrInfo) device.addr_info = addrInfo;

    return device;
}

// 'ip -o addr show', also supported by busybox
export function parseIpAddrOneline(output: string): Map<string, AddrInfo> {
    const addresses = new Map<string, AddrInfo>();

    for(const line of output.split('\n')) {
        const match = /^\d+:\s+([^\s@]+)\S*\s+(inet6?)\s+([^\\]+)/.exec(line);
        if(!match) continue;

        const [, name, family, rest] = match;
        const words = rest.trim().split(/\s+/);
        const after = (key: string) => {
            const index = words.indexOf(key);
            return index === -1 ? undefined : words[index + 1];
        };

        const peer = after('peer');
        const [local, prefixlen] = words[0].split('/');
        const info: AddrInfo[number] = { family, local };

        const prefix = parseInt(prefixlen ?? peer?.split('/')[1] ?? '', 10);
        if(!isNaN(prefix)) info.prefixlen = prefix;
        if(peer) info.peer = peer.split('/')[0];
        const broadcast = after('brd');
        if(broadcast) info.broadcast = broadcast;
        const scope = after('scope');
        if(scope) info.scope = scope;

        if(!addresses.has(name)) addresses.set(name, []);
        addresses.get(name)?.push(info);
    }

    return addresses;
}

// IPv4 default routes from /proc/net/route, like 'ip route show default'
export function parseProcNetRoute(content: string, littleEndian: boolean): RouteInfo[] {
    const toIp = (hex: string) => {
        const bytes = [0, 2, 4, 6].map(i => parseInt(hex.substring(i, i + 2), 16));
        return (littleEndian ? bytes.reverse() : bytes).join('.');
    };

    const routes: RouteInfo[] = [];
    for(const line of content.split('\n').slice(1)) {
        const [device, destination, gateway, flags, , , metric, mask] = line.trim().split(/\s+/);
        if(!mask || destination !== '00000000' || mask !== '00000000') continue;

        const bits = parseInt(flags, 16);
        // RTF_UP set and RTF_REJECT not set
        if(!(bits & 0x1) || bits & 0x200) continue;

        routes.push({
            destination: 'default',
            // RTF_GATEWAY
            gateway: bits & 0x2 ? toIp(gateway) : '',
            device,
            metric: parseInt(metric, 10) || 0,
            flags: [],
        } as unknown as RouteInfo);
    }

    return routes.sort((a, b) => a.metric - b.metric);
}
