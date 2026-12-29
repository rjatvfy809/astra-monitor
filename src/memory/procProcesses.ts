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

// Process list read from procfs, for systems where 'ps' can't sort (busybox)

// same columns and order as 'ps -eo pid,rss,%mem --sort=-%mem'
export function formatProcProcesses(
    statuses: { pid: string; status: string }[],
    meminfo: string
): string {
    const total = parseInt(/^MemTotal:\s+(\d+)/m.exec(meminfo)?.[1] ?? '', 10);

    const lines = statuses
        .map(({ pid, status }) => ({
            pid,
            // kernel threads have no VmRSS
            rss: parseInt(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? '0', 10),
        }))
        .sort((a, b) => b.rss - a.rss)
        .map(({ pid, rss }) => `${pid} ${rss} ${(total ? (rss * 100) / total : 0).toFixed(1)}`);

    return ['PID RSS %MEM', ...lines].join('\n');
}
