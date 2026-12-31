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

import St from 'gi://St';
import Clutter from 'gi://Clutter';

import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import MenuBase from '../menu.js';
import Grid from '../grid.js';
import Utils from '../utils/utils.js';
import AnimationUtils from '../utils/animationUtils.js';
import MemoryGraph from './memoryGraph.js';
import MemoryMonitor, { MemoryUsage, SwapUsage } from './memoryMonitor.js';
import MemoryBars from './memoryBars.js';
import SwapBars from './swapBars.js';
import Config from '../config.js';

type QuantityLabels = { quantity: St.Label; percentage: St.Label };

type MemoryUsagePopup = MenuBase & {
    rows?: Map<keyof MemoryUsage, QuantityLabels>;
};

type TopProcess = {
    label: St.Label;
    usage: St.Label;
    percentage: St.Label;
};

type TopProcessesPopup = MenuBase & {
    processes?: Map<
        number,
        {
            label: St.Label;
            usage: St.Label;
            percentage: St.Label;
            description: St.Label;
        }
    >;
};

type MemorySwapPopup = MenuBase & {
    rows?: Map<keyof SwapUsage, QuantityLabels>;
    devicesTitle?: St.Label;
    devicesGrid?: InstanceType<typeof Grid>;
    devices?: string;
};

export default class MemoryMenu extends MenuBase {
    private memoryTotalQty!: St.Label;
    private memoryAllocatedQty!: St.Label;
    private memoryUsedQty!: St.Label;
    private memoryFreeQty!: St.Label;

    private memoryBar!: InstanceType<typeof MemoryBars>;
    private memoryUsagePercLabel!: St.Label;
    private graph!: InstanceType<typeof MemoryGraph>;
    private memoryUsagePopup!: MemoryUsagePopup;

    private topProcesses!: TopProcess[];
    private topProcessesPopup!: TopProcessesPopup;

    private swapBar!: InstanceType<typeof SwapBars>;
    private swapPercLabel!: St.Label;
    private swapUsedQty!: St.Label;
    private swapTotalQty!: St.Label;
    private memorySwapPopup!: MemorySwapPopup;

    constructor(sourceActor: St.Widget, arrowAlignment: number, arrowSide: St.Side) {
        super(sourceActor, arrowAlignment, { name: 'Memory Menu', arrowSide });

        this.addMenuSection(_('Memory'));
        this.addUsage();
        this.addTopProcesses();
        this.addSwap();
        this.addUtilityButtons('memory');
    }

    addUsage() {
        const defaultStyle = '';

        const hoverButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
        });

        const grid = new Grid({ styleClass: 'astra-monitor-menu-subgrid' });
        hoverButton.set_child(grid);

        // Total Memory
        let label = new St.Label({
            text: _('Total:'),
            styleClass: 'astra-monitor-menu-label',
            xExpand: true,
        });
        grid.addToGrid(label);
        this.memoryTotalQty = new St.Label({
            text: '',
            styleClass: 'astra-monitor-menu-value',
            style: 'width:4.2em;',
        });
        grid.addToGrid(MenuBase.createLoadingValue(this.memoryTotalQty));

        // Allocated Memory
        label = new St.Label({
            text: _('Allocated:'),
            styleClass: 'astra-monitor-menu-label',
            xExpand: true,
        });
        grid.addToGrid(label);
        this.memoryAllocatedQty = new St.Label({
            text: '',
            styleClass: 'astra-monitor-menu-value',
            style: 'width:4.2em;',
        });
        grid.addToGrid(MenuBase.createLoadingValue(this.memoryAllocatedQty));

        // Used Memory
        label = new St.Label({
            text: _('Used:'),
            styleClass: 'astra-monitor-menu-label',
            xExpand: true,
        });
        grid.addToGrid(label);
        this.memoryUsedQty = new St.Label({
            text: '',
            styleClass: 'astra-monitor-menu-value',
            style: 'width:4.2em;',
        });
        grid.addToGrid(MenuBase.createLoadingValue(this.memoryUsedQty));
        // Free Memory
        label = new St.Label({
            text: _('Free:'),
            styleClass: 'astra-monitor-menu-label',
            xExpand: true,
        });
        grid.addToGrid(label);
        this.memoryFreeQty = new St.Label({
            text: '',
            styleClass: 'astra-monitor-menu-value',
            style: 'width:4.2em;',
        });
        grid.addToGrid(MenuBase.createLoadingValue(this.memoryFreeQty));

        // Bar
        {
            //TODO: replace with Grid
            const barGrid = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.VERTICAL,
                }),
                style: 'margin-left:0;',
            });

            //TODO: make width customizable!?
            this.memoryBar = new MemoryBars({
                numBars: 1,
                width: 200 - 2,
                height: 0.8,
                mini: false,
                layout: 'horizontal',
                xAlign: Clutter.ActorAlign.START,
                style: 'margin-left:0.5em;margin-bottom:0;margin-right:0;border:solid 1px #555;',
            });
            (barGrid.layoutManager as any).attach(this.memoryBar, 0, 0, 1, 1);

            this.memoryUsagePercLabel = new St.Label({
                text: '0%',
                style: 'width:2.7em;font-size:0.8em;text-align:right;',
                yAlign: Clutter.ActorAlign.END,
            });
            (barGrid.layoutManager as any).attach(this.memoryUsagePercLabel, 1, 0, 1, 1);

            grid.addToGrid(barGrid, 2);
        }

        //TODO: make width customizable!?
        this.graph = new MemoryGraph({
            width: 200,
            mini: false,
            breakdownConfig: 'memory-menu-graph-breakdown',
        });
        grid.addToGrid(this.graph, 2);

        this.createUsagePopup(hoverButton);

        hoverButton.connect('enter-event', () => {
            hoverButton.style = defaultStyle + this.selectionStyle;
            if(this.memoryUsagePopup)
                this.memoryUsagePopup.open(AnimationUtils.getMenuParams(true));
        });

        hoverButton.connect('leave-event', () => {
            hoverButton.style = defaultStyle;
            if(this.memoryUsagePopup)
                this.memoryUsagePopup.close(AnimationUtils.getMenuParams(true));
        });

        this.addToMenu(hoverButton, 2);
    }

    createUsagePopup(sourceActor: St.Widget) {
        this.memoryUsagePopup = new MenuBase(sourceActor, 0.05, { numCols: 3 });
        this.memoryUsagePopup.addMenuSection(_('Memory Usage Raw Info'));

        this.memoryUsagePopup.rows = this.addQuantityRows<keyof MemoryUsage>(
            this.memoryUsagePopup,
            [
                ['total', _('Total')],
                ['allocated', _('Allocated')],
                ['used', _('Used')],
                ['free', _('Free')],
                ['available', _('Available')],
                ['allocatable', _('Allocatable')],
                ['active', _('Active')],
                ['buffers', _('Buffers')],
                ['cached', _('Cached')],
            ]
        );
    }

    private addQuantityRows<K extends string>(
        popup: MenuBase,
        rows: [K, string][]
    ): Map<K, QuantityLabels> {
        const labels = new Map<K, QuantityLabels>();
        for(const [key, text] of rows) {
            popup.addToMenu(new St.Label({ text, styleClass: 'astra-monitor-menu-sub-key' }));

            const quantity = new St.Label({ text: '', style: 'width:4.5em;text-align:right;' });
            popup.addToMenu(quantity);
            const percentage = new St.Label({ text: '', style: 'width:4em;text-align:right;' });
            popup.addToMenu(percentage);

            labels.set(key, { quantity, percentage });
        }
        return labels;
    }

    private setQuantity(labels: QuantityLabels, value: number | undefined, total: number) {
        if(value === undefined || isNaN(value)) {
            labels.quantity.text = '-';
            labels.percentage.text = '';
            return;
        }
        const unit = Config.get_string('memory-unit');
        labels.quantity.text = Utils.formatBytes(value, unit as any, 3);
        labels.percentage.text = ((value / total) * 100).toFixed(1) + '%';
    }

    addTopProcesses() {
        this.addMenuSection(_('Top processes'));

        const defaultStyle = '';

        const hoverButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
        });

        const grid = new Grid({ numCols: 3, styleClass: 'astra-monitor-menu-subgrid' });

        this.topProcesses = [];

        //TODO: allow to customize number of processes to show in the menu
        const numProcesses = 5;
        for(let i = 0; i < numProcesses; i++) {
            const label = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-cmd-name',
                xExpand: true,
            });
            grid.addToGrid(MenuBase.createLoadingValue(label));
            const usage = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-cmd-usage',
                style: 'width:4.5em;',
            });
            grid.addToGrid(usage);
            const percentage = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-cmd-usage',
                style: 'width:4em;',
            });
            grid.addToGrid(percentage);
            this.topProcesses.push({ label, usage, percentage });
        }

        hoverButton.set_child(grid);

        this.createTopProcessesPopup(hoverButton);

        hoverButton.connect('enter-event', () => {
            hoverButton.style = defaultStyle + this.selectionStyle;
            if(this.topProcessesPopup)
                this.topProcessesPopup.open(AnimationUtils.getMenuParams(true));
        });

        hoverButton.connect('leave-event', () => {
            hoverButton.style = defaultStyle;
            if(this.topProcessesPopup)
                this.topProcessesPopup.close(AnimationUtils.getMenuParams(true));
        });
        this.addToMenu(hoverButton, 2);
    }

    createTopProcessesPopup(sourceActor: St.Widget) {
        this.topProcessesPopup = new MenuBase(sourceActor, 0.05);
        this.topProcessesPopup.addMenuSection(_('Top processes'));
        this.topProcessesPopup.processes = new Map();

        const grid = new Grid({ numCols: 3, styleClass: 'astra-monitor-menu-subgrid' });

        for(let i = 0; i < MemoryMonitor.TOP_PROCESSES_LIMIT; i++) {
            const usage = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-cmd-usage',
                style: 'width:4em;',
                yExpand: true,
                yAlign: Clutter.ActorAlign.CENTER,
            });
            grid.addGrid(usage, 0, i * 2, 1, 2);
            const percentage = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-cmd-usage',
                style: 'width:3.5em;',
                yExpand: true,
                yAlign: Clutter.ActorAlign.CENTER,
            });
            grid.addGrid(percentage, 1, i * 2, 1, 2);
            const label = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-cmd-name-full',
            });
            grid.addGrid(label, 2, i * 2, 1, 1);
            const description = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-cmd-description',
            });
            grid.addGrid(description, 2, i * 2 + 1, 1, 1);
            this.topProcessesPopup.processes.set(i, { label, usage, percentage, description });
        }

        this.topProcessesPopup.addToMenu(grid, 2);
    }

    addSwap() {
        this.addMenuSection(_('Swap'));

        const defaultStyle = '';

        const hoverButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
        });

        const grid = new Grid({ numCols: 2, styleClass: 'astra-monitor-menu-subgrid' });

        //{
        const swapGrid = new St.Widget({
            layoutManager: new Clutter.GridLayout({ orientation: Clutter.Orientation.VERTICAL }),
            style: 'margin-bottom:0.3em;',
        });

        this.swapBar = new SwapBars({
            numBars: 1,
            width: 200 - 2 - 2,
            height: 0.8,
            mini: false,
            layout: 'horizontal',
            xAlign: Clutter.ActorAlign.START,
            style: 'margin-left:0.5em;margin-bottom:0;margin-right:0;border:solid 1px #555;',
        });
        (swapGrid.layoutManager as any).attach(this.swapBar, 0, 0, 1, 1);

        this.swapPercLabel = new St.Label({
            text: '0%',
            style: 'width:2.7em;font-size:0.8em;text-align:right;',
            yAlign: Clutter.ActorAlign.END,
        });
        (swapGrid.layoutManager as any).attach(this.swapPercLabel, 1, 0, 1, 1);

        grid.addToGrid(swapGrid, 2);
        //}

        const swapUsedLabel = new St.Label({
            text: _('Used:'),
            styleClass: 'astra-monitor-menu-label',
            xExpand: true,
        });
        grid.addToGrid(swapUsedLabel);

        this.swapUsedQty = new St.Label({
            text: '',
            styleClass: 'astra-monitor-menu-value',
            style: 'width:4.2em;',
        });
        grid.addToGrid(this.swapUsedQty);

        const swapTotalLabel = new St.Label({
            text: _('Total:'),
            styleClass: 'astra-monitor-menu-label',
            xExpand: true,
        });
        grid.addToGrid(swapTotalLabel);

        this.swapTotalQty = new St.Label({
            text: '',
            styleClass: 'astra-monitor-menu-value',
            style: 'width:4.2em;',
        });
        grid.addToGrid(this.swapTotalQty);

        hoverButton.set_child(grid);

        this.createSwapPopup(hoverButton);

        hoverButton.connect('enter-event', () => {
            hoverButton.style = defaultStyle + this.selectionStyle;
            if(this.memorySwapPopup) this.memorySwapPopup.open(AnimationUtils.getMenuParams(true));
        });

        hoverButton.connect('leave-event', () => {
            hoverButton.style = defaultStyle;
            if(this.memorySwapPopup)
                this.memorySwapPopup.close(AnimationUtils.getMenuParams(true));
        });
        this.addToMenu(hoverButton, 2);
    }

    createSwapPopup(sourceActor: St.Widget) {
        this.memorySwapPopup = new MenuBase(sourceActor, 0.05, { numCols: 3 });
        this.memorySwapPopup.addMenuSection(_('Swap Info'));

        this.memorySwapPopup.rows = this.addQuantityRows<keyof SwapUsage>(this.memorySwapPopup, [
            ['total', _('Total')],
            ['used', _('Used')],
            ['free', _('Free')],
            ['cached', _('Cached')],
            ['zswap', _('Zswap')],
            ['zswapped', _('Zswapped')],
        ]);

        //Swap Devices
        const devicesTitle = this.memorySwapPopup.addMenuSection(_('Swap Devices'));
        this.memorySwapPopup.devicesTitle = devicesTitle;

        const devicesGrid = new Grid({
            numCols: 1,
            styleClass: 'astra-monitor-menu-subgrid',
            xExpand: true,
        });
        this.memorySwapPopup.devicesGrid = devicesGrid;
        this.memorySwapPopup.devices = '';

        this.memorySwapPopup.addToMenu(devicesGrid, 3);
    }

    async onOpen() {
        //Update memory usage percentage label
        this.updateFreshOrShowLoading(
            Utils.memoryMonitor,
            'memoryUsage',
            'memoryUsage',
            this.showMemoryUsageLoading.bind(this)
        );
        Utils.memoryMonitor.listen(
            this,
            'memoryUsage',
            this.update.bind(this, 'memoryUsage', false)
        );
        this.scheduleOpenUpdate('memoryUsage', Utils.memoryMonitor, () => {
            Utils.memoryMonitor.requestUpdate('memoryUsage');
        });

        //Update graph history
        if(this.canUseCachedValue(Utils.memoryMonitor, 'memoryUsage')) this.update('graph', true);
        Utils.memoryMonitor.listen(
            this.graph,
            'memoryUsage',
            this.update.bind(this, 'graph', false)
        );

        this.updateFreshOrShowLoading(
            Utils.memoryMonitor,
            'topProcesses',
            'topProcesses',
            this.clearTopProcesses.bind(this)
        );
        Utils.memoryMonitor.listen(
            this,
            'topProcesses',
            this.update.bind(this, 'topProcesses', false)
        );
        this.scheduleOpenUpdate('topProcesses', Utils.memoryMonitor, () => {
            Utils.memoryMonitor.requestUpdate('topProcesses');
        });

        this.updateFreshOrShowLoading(
            Utils.memoryMonitor,
            'swapUsage',
            'swapUsage',
            this.clearSwapUsage.bind(this)
        );
        Utils.memoryMonitor.listen(this, 'swapUsage', this.update.bind(this, 'swapUsage', false));
        this.scheduleOpenUpdate('swapUsage', Utils.memoryMonitor, () => {
            Utils.memoryMonitor.requestUpdate('swapUsage');
        });
    }

    onClose() {
        super.onClose();
        Utils.memoryMonitor.unlisten(this, 'memoryUsage');
        Utils.memoryMonitor.unlisten(this.graph, 'memoryUsage');
        Utils.memoryMonitor.unlisten(this, 'topProcesses');
        Utils.memoryMonitor.unlisten(this, 'swapUsage');
    }

    private showMemoryUsageLoading() {
        this.memoryBar.setUsage([]);
        this.memoryUsagePercLabel.text = '';
        for(const label of [
            this.memoryTotalQty,
            this.memoryUsedQty,
            this.memoryAllocatedQty,
            this.memoryFreeQty,
        ]) {
            this.setLoading(label, true);
        }
    }

    /** Clear elements before updating them (in case of a lagging update) */
    private clearTopProcesses() {
        for(const process of this.topProcesses) {
            this.setLoading(process.label, true);
            process.label.text = '';
            process.usage.text = '';
            process.percentage.text = '';
        }

        for(const popup of this.topProcessesPopup?.processes?.values() ?? []) {
            popup.label.text = '';
            popup.usage.text = '';
            popup.percentage.text = '';
            popup.description.text = '';
        }
    }

    private clearSwapUsage() {
        this.swapBar.setUsage(null);
        this.swapPercLabel.text = '';
        this.swapTotalQty.text = '-';
        this.swapUsedQty.text = '-';

        for(const labels of this.memorySwapPopup?.rows?.values() ?? []) {
            labels.quantity.text = '-';
            labels.percentage.text = '';
        }
        this.updateSwapDevices([]);
    }

    private updateSwapDevices(devices: SwapUsage['devices']) {
        const popup = this.memorySwapPopup;
        const grid = popup?.devicesGrid;
        if(!grid) return;

        const visible = !!devices && devices.length > 0;
        popup.devicesTitle!.visible = visible;
        grid.visible = visible;

        const unit = Config.get_string('memory-unit');
        const hash = visible ? unit + JSON.stringify(devices) : '';
        if(popup.devices === hash) return;
        popup.devices = hash;

        grid.clear();
        for(const device of devices ?? []) {
            const deviceGrid = new Grid({
                numCols: 2,
                styleClass: 'astra-monitor-menu-subgrid',
                xExpand: true,
            });

            deviceGrid.addToGrid(
                new St.Label({
                    text: device.device,
                    styleClass: 'astra-monitor-menu-label',
                    xExpand: true,
                }),
                2
            );

            deviceGrid.addToGrid(
                new St.Label({
                    text: Utils.capitalize(device.type),
                    styleClass: 'astra-monitor-menu-unmonitored',
                    xExpand: true,
                })
            );

            deviceGrid.addToGrid(
                new St.Label({
                    text:
                        Utils.formatBytes(device.used, unit as any, 3) +
                        ' / ' +
                        Utils.formatBytes(device.size, unit as any, 3),
                    styleClass: 'astra-monitor-menu-value',
                    xExpand: true,
                })
            );

            grid.addToGrid(deviceGrid);
        }
    }

    update(code: string, forced: boolean = false) {
        if(!this.needsUpdate(code, forced)) return;

        if(code === 'memoryUsage') {
            const unit = Config.get_string('memory-unit');
            const memoryUsage = Utils.memoryMonitor.getCurrentValue('memoryUsage');

            if(memoryUsage && memoryUsage.total && !isNaN(memoryUsage.total)) {
                for(const label of [
                    this.memoryTotalQty,
                    this.memoryUsedQty,
                    this.memoryAllocatedQty,
                    this.memoryFreeQty,
                ]) {
                    this.setLoading(label, false);
                }

                this.memoryBar.setUsage([memoryUsage]);
                this.memoryTotalQty.text = Utils.formatBytes(memoryUsage.total, unit as any, 3);
                this.memoryUsagePercLabel.text =
                    Math.round((memoryUsage.used / memoryUsage.total) * 100.0) + '%';

                const format = (value: number) =>
                    isNaN(value) ? '-' : Utils.formatBytes(value, unit as any, 3);
                this.memoryUsedQty.text = format(memoryUsage.used);
                this.memoryAllocatedQty.text = format(memoryUsage.allocated);
                this.memoryFreeQty.text = format(memoryUsage.free);

                for(const [key, labels] of this.memoryUsagePopup?.rows ?? [])
                    this.setQuantity(labels, memoryUsage[key], memoryUsage.total);
            } else {
                this.showMemoryUsageLoading();
            }
            return;
        }
        if(code === 'graph') {
            const usage = Utils.memoryMonitor.getUsageHistory('memoryUsage');
            this.graph.setUsageHistory(usage);
            return;
        }
        if(code === 'topProcesses') {
            const topProcesses = Utils.memoryMonitor.getCurrentValue('topProcesses');
            if(!topProcesses || !Array.isArray(topProcesses)) {
                this.clearTopProcesses();
                return;
            }

            const unit = Config.get_string('memory-unit');
            const loading = this.isOpenUpdatePending('topProcesses');

            for(let i = 0; i < MemoryMonitor.TOP_PROCESSES_LIMIT; i++) {
                const label = this.topProcesses[i];
                const popup = this.topProcessesPopup?.processes?.get(i);

                if(!topProcesses[i]) {
                    if(label) {
                        this.setLoading(label.label, loading);
                        label.label.text = loading ? '' : '-';
                        label.usage.text = '';
                        label.percentage.text = '';
                    }
                    if(popup) {
                        popup.label.text = '';
                        popup.description.text = '';
                        popup.usage.text = '';
                        popup.percentage.text = '';
                    }
                    continue;
                }

                const process = topProcesses[i].process;
                const usage = Utils.formatBytes(topProcesses[i].usage, unit as any, 3);
                const percentage = topProcesses[i].percentage.toFixed(1) + '%';

                if(label) {
                    this.setLoading(label.label, false);
                    label.label.text = process.exec;
                    label.usage.text = usage;
                    label.percentage.text = percentage;
                }
                if(popup) {
                    popup.label.text = process.exec;
                    popup.description.text = process.cmd;
                    popup.usage.text = usage;
                    popup.percentage.text = percentage;
                }
            }
            return;
        }
        if(code === 'swapUsage') {
            const swapUsage = Utils.memoryMonitor.getCurrentValue('swapUsage');

            if(swapUsage && swapUsage.total && !isNaN(swapUsage.total)) {
                const unit = Config.get_string('memory-unit');

                this.swapBar.setUsage(swapUsage);

                const perc = (swapUsage.used / swapUsage.total) * 100.0;
                if(!isNaN(perc)) this.swapPercLabel.text = Math.round(perc) + '%';
                else this.swapPercLabel.text = '0%';

                this.swapTotalQty.text = Utils.formatBytes(swapUsage.total, unit as any, 3);
                this.swapUsedQty.text = Utils.formatBytes(swapUsage.used, unit as any, 3);

                for(const [key, labels] of this.memorySwapPopup?.rows ?? [])
                    this.setQuantity(labels, swapUsage[key] as number, swapUsage.total);
                this.updateSwapDevices(swapUsage.devices);
            } else {
                this.clearSwapUsage();
            }
            return;
        }
    }

    override destroy() {
        this.close(AnimationUtils.getMenuParams(false));
        this.onClose();

        Config.clear(this);

        this.memoryBar?.destroy();
        this.memoryBar = undefined as any;

        this.graph?.destroy();
        this.graph = undefined as any;

        this.memoryUsagePopup?.destroy();
        this.memoryUsagePopup = undefined as any;

        this.topProcessesPopup?.destroy();
        this.topProcessesPopup = undefined as any;

        this.swapBar?.destroy();
        this.swapBar = undefined as any;

        this.memorySwapPopup?.destroy();
        this.memorySwapPopup = undefined as any;

        super.destroy();
    }
}
