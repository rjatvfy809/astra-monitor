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
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import Config from '../config.js';
import Grid from '../grid.js';
import MenuBase from '../menu.js';
import Utils from '../utils/utils.js';
import AnimationUtils from '../utils/animationUtils.js';
import NpuGraph from './npuGraph.js';
import { NpuUsage } from './npuMetrics.js';

type NpuGraphType = InstanceType<typeof NpuGraph>;

const COLUMNS_PER_ROW = 4;

export default class NpuMenu extends MenuBase {
    private graph!: NpuGraphType;
    private loadValue!: St.Label;
    private powerValue!: St.Label;
    private clockValue!: St.Label;
    private mpClockValue!: St.Label;
    private readsValue!: St.Label;
    private writesValue!: St.Label;
    private memoryValue!: St.Label;
    /** rows only one vendor fills, with their title labels */
    private vendorRows: { vendor: 'AMD' | 'Intel'; actors: St.Label[] }[] = [];
    private columnValues: St.Label[] = [];
    private columnsSection!: St.Label;
    private columnsGrid!: InstanceType<typeof Grid>;
    private unavailableLabel!: St.Label;

    constructor(sourceActor: St.Widget, arrowAlignment: number, arrowSide: St.Side) {
        super(sourceActor, arrowAlignment, { name: 'Npu Menu', arrowSide });

        this.addNpuSection();
        this.addColumnsSection();
        this.addUtilityButtons('npu');
    }

    addNpuSection() {
        this.addMenuSection(_('NPU'));

        this.unavailableLabel = new St.Label({
            text: _('No supported NPU found'),
            styleClass: 'astra-monitor-menu-label-warning',
            visible: false,
        });
        this.addToMenu(this.unavailableLabel, 2);

        //TODO: make width customizable!?
        this.graph = new NpuGraph({
            width: 200,
            mini: false,
        });
        this.addToMenu(this.graph, 2);

        const grid = new Grid({ styleClass: 'astra-monitor-menu-subgrid' });
        this.loadValue = this.addValueRow(grid, _('Load:'));
        this.powerValue = this.addValueRow(grid, _('Power:'), 'AMD');
        this.clockValue = this.addValueRow(grid, _('NPU clock:'));
        this.mpClockValue = this.addValueRow(grid, _('MP clock:'), 'AMD');
        this.readsValue = this.addValueRow(grid, _('Read:'), 'AMD');
        this.writesValue = this.addValueRow(grid, _('Write:'), 'AMD');
        this.memoryValue = this.addValueRow(grid, _('Memory:'), 'Intel');
        this.addToMenu(grid, 2);
    }

    addColumnsSection() {
        this.columnsSection = this.addMenuSection(_('Columns'));
        this.columnsSection.hide();

        this.columnsGrid = new Grid({
            numCols: COLUMNS_PER_ROW,
            styleClass: 'astra-monitor-menu-subgrid',
        });
        this.columnsGrid.hide();
        this.addToMenu(this.columnsGrid, 2);
    }

    private addValueRow(
        grid: InstanceType<typeof Grid>,
        text: string,
        vendor?: 'AMD' | 'Intel'
    ): St.Label {
        const label = new St.Label({ text, styleClass: 'astra-monitor-menu-label' });
        grid.addToGrid(label);

        const value = new St.Label({
            text: '-',
            xExpand: true,
            xAlign: Clutter.ActorAlign.END,
            styleClass: 'astra-monitor-menu-value',
        });
        grid.addToGrid(value);

        if(vendor) this.vendorRows.push({ vendor, actors: [label, value] });
        return value;
    }

    private updateColumns(columns: number[]) {
        if(this.columnValues.length !== columns.length) {
            this.columnsGrid.clear();
            this.columnValues = columns.map(() => {
                const value = new St.Label({
                    text: '-',
                    xExpand: true,
                    xAlign: Clutter.ActorAlign.CENTER,
                    styleClass: 'astra-monitor-menu-value',
                });
                this.columnsGrid.addToGrid(value);
                return value;
            });
            this.columnsSection.visible = columns.length > 0;
            this.columnsGrid.visible = columns.length > 0;
        }

        for(let i = 0; i < columns.length; i++)
            this.columnValues[i].text = `${Math.round(columns[i])}%`;
    }

    override async onOpen() {
        this.update('npuUsage', true);

        Utils.npuMonitor.listen(this, 'npuUsage', this.update.bind(this, 'npuUsage', false));
    }

    override onClose() {
        super.onClose();
        Utils.npuMonitor.unlisten(this);
    }

    update(code: string, forced: boolean = false) {
        if(!this.needsUpdate(code, forced)) return;

        if(code !== 'npuUsage') return;

        const available = Utils.npuMonitor.isAvailable;
        this.unavailableLabel.visible = !available;
        this.graph.visible = available;
        const driver = Utils.npuMonitor.unsupportedDriver;
        this.unavailableLabel.text = _('No supported NPU found') + (driver ? ` (${driver})` : '');

        // Until an NPU is found the rows of AMD are shown
        const vendor = Utils.npuMonitor.vendor ?? 'AMD';
        for(const row of this.vendorRows) {
            for(const actor of row.actors) actor.visible = row.vendor === vendor;
        }

        const history: (NpuUsage | null)[] = Utils.npuMonitor.getUsageHistory('npuUsage');
        this.graph.setUsageHistory(history);

        const usage = history[0];
        const format = (value: number | null | undefined, unit: string) =>
            value === null || value === undefined ? '-' : `${value} ${unit}`;

        this.loadValue.text = usage ? `${Math.round(usage.total)}%` : '-';
        this.powerValue.text = usage
            ? format(usage.power === null ? null : +(usage.power / 1000).toFixed(2), 'W')
            : '-';
        this.clockValue.text =
            usage?.clock != null && usage.maxClock != null
                ? `${usage.clock} / ${usage.maxClock} MHz`
                : format(usage?.clock, 'MHz');
        this.memoryValue.text =
            usage?.memory != null
                ? Utils.formatBytes(usage.memory, Config.get_string('memory-unit') as any, 3)
                : '-';
        this.mpClockValue.text = format(usage?.mpClock, 'MHz');
        this.readsValue.text = format(usage?.reads, 'MB/s');
        this.writesValue.text = format(usage?.writes, 'MB/s');

        if(usage) this.updateColumns(usage.columns);
    }

    override destroy() {
        this.close(AnimationUtils.getMenuParams(false));
        this.onClose();
        Config.clear(this);
        this.graph?.destroy();
        this.graph = undefined as any;
        super.destroy();
    }
}
