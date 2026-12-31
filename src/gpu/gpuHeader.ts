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

import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import Header from '../header.js';
import Config from '../config.js';
import Utils from '../utils/utils.js';
import AnimationUtils from '../utils/animationUtils.js';
import GpuMenu from './gpuMenu.js';
import GpuActivityGraph from './gpuActivityGraph.js';
import GpuMemoryGraph from './gpuMemoryGraph.js';
import GpuActivityBars from './gpuActivityBars.js';
import GpuMemoryBars from './gpuMemoryBars.js';
import MenuBase from '../menu.js';
import { GenericGpuInfo } from './gpuMonitor.js';

type TooltipMenu = PopupMenu.PopupMenu & {
    actor: St.Widget;
};

type TooltipItem = PopupMenu.PopupMenuItem & {
    label: St.Label;
};

export default GObject.registerClass(
    class GpuHeader extends Header {
        protected icon!: St.Icon;
        protected activityBar!: InstanceType<typeof GpuActivityBars>;
        protected activityGraph!: InstanceType<typeof GpuActivityGraph>;
        protected activityPercentage!: St.Label;
        protected memoryBar!: InstanceType<typeof GpuMemoryBars>;
        protected memoryGraph!: InstanceType<typeof GpuMemoryGraph>;
        protected memoryPercentage!: St.Label;

        protected tooltipMenu!: TooltipMenu;
        protected tooltipItem!: TooltipItem;

        constructor() {
            super('GPU Header');

            this.buildIcon();
            this.buildActivityBar();
            this.buildActivityGraph();
            this.buildActivityPercentage();
            this.buildMemoryBar();
            this.buildMemoryGraph();
            this.buildMemoryPercentage();

            this.addOrReorderIndicators();

            const menu = new GpuMenu(this, 0.5, MenuBase.arrowAlignement);
            this.setMenu(menu);

            Config.connect(
                this,
                'changed::gpu-indicators-order',
                this.addOrReorderIndicators.bind(this)
            );
        }

        get showConfig() {
            return 'gpu-header-show';
        }

        addOrReorderIndicators() {
            const indicators = Utils.getIndicatorsOrder('gpu');

            let position = 0;
            for(const indicator of indicators) {
                let widget;
                switch(indicator) {
                    case 'icon':
                        widget = this.icon;
                        break;
                    case 'activity bar':
                        widget = this.activityBar;
                        break;
                    case 'activity graph':
                        widget = this.activityGraph;
                        break;
                    case 'activity percentage':
                        widget = this.activityPercentage;
                        break;
                    case 'memory bar':
                        widget = this.memoryBar;
                        break;
                    case 'memory graph':
                        widget = this.memoryGraph;
                        break;
                    case 'memory percentage':
                        widget = this.memoryPercentage;
                        break;
                }

                if(widget) {
                    if(widget.get_parent()) this.remove_child(widget);
                    this.insert_child_at_index(widget, position++);
                }
            }
        }

        buildIcon() {
            const defaultStyle = 'margin-left:2px;margin-right:4px;';
            let iconSize = Config.get_int('gpu-header-icon-size');
            iconSize = Math.max(8, Math.min(30, iconSize));
            this.icon = new St.Icon({
                fallbackGicon: Utils.getLocalIcon('am-gpu-symbolic'),
                style: defaultStyle,
                iconSize: iconSize,
                yExpand: false,
                yAlign: Clutter.ActorAlign.CENTER,
                xAlign: Clutter.ActorAlign.CENTER,
            });

            const setIconName = () => {
                const iconCustom = Config.get_string('gpu-header-icon-custom');
                if(iconCustom) this.icon.iconName = iconCustom;
                // @ts-expect-error gicon shouldn't be null, but we do have a fallback icon
                else this.icon.gicon = Utils.getLocalIcon('am-gpu-symbolic');
            };
            setIconName();

            let baseColor = '';
            let alertColor = '';
            const alerts = new Set();

            const updateIconColor = () => {
                if(alerts.size > 0) this.icon.style = defaultStyle + 'color:' + alertColor + ';';
                else if(baseColor) this.icon.style = defaultStyle + 'color:' + baseColor + ';';
                else this.icon.style = defaultStyle;
            };

            const setAlert = (name: string, active: boolean) => {
                if(alerts.has(name) === active) return;
                if(active) alerts.add(name);
                else alerts.delete(name);
                updateIconColor();
            };

            const setIconBaseColor = () => {
                baseColor = Config.get_string('gpu-header-icon-color') || '';
                updateIconColor();
            };
            const setIconAlertColor = () => {
                alertColor = Config.get_string('gpu-header-icon-alert-color') || '';
                updateIconColor();
            };

            setIconBaseColor();
            setIconAlertColor();
            updateIconColor();

            Config.bind('gpu-header-icon', this.icon, 'visible', Gio.SettingsBindFlags.GET);
            Config.bind('gpu-header-icon-size', this.icon, 'icon_size', Gio.SettingsBindFlags.GET);
            Config.connect(this.icon, 'changed::gpu-header-icon-custom', setIconName.bind(this));
            Config.connect(
                this.icon,
                'changed::gpu-header-icon-color',
                setIconBaseColor.bind(this)
            );
            Config.connect(
                this.icon,
                'changed::gpu-header-icon-alert-color',
                setIconAlertColor.bind(this)
            );

            Utils.gpuMonitor.listen(this.icon, 'gpuUpdate', (data: Map<string, GenericGpuInfo>) => {
                if(!Config.get_boolean('gpu-header-icon')) return;

                const activityThreshold =
                    Config.get_int('gpu-header-activity-percentage-icon-alert-threshold') || 0;
                const memoryThreshold =
                    Config.get_int('gpu-header-memory-percentage-icon-alert-threshold') || 0;
                if(activityThreshold === 0 && memoryThreshold === 0) {
                    if(alerts.size > 0) {
                        alerts.clear();
                        updateIconColor();
                    }
                    return;
                }

                const gpuData = this.getMainGpuData(data);
                if(!gpuData) return;

                const activity = gpuData.activity?.GFX;
                if(activityThreshold === 0) setAlert('gpuActivity', false);
                else if(activity !== undefined)
                    setAlert('gpuActivity', activity >= activityThreshold);

                const memory = gpuData.vram?.percent;
                if(memoryThreshold === 0) setAlert('gpuMemory', false);
                else if(memory !== undefined) setAlert('gpuMemory', memory >= memoryThreshold);
            });
        }

        /** @returns nothing when the update is about the GPUs of another vendor */
        private getMainGpuData(data?: Map<string, GenericGpuInfo>): GenericGpuInfo | undefined {
            const mainGpu = Utils.gpuMonitor.getMainGpu();
            if(!mainGpu) return undefined;
            return data?.get(Utils.getPCI(mainGpu));
        }

        /** Samples of the main GPU: each vendor adds its own ones to the history */
        private getMainGpuHistory(): Map<string, GenericGpuInfo>[] {
            const usage: Map<string, GenericGpuInfo>[] = Utils.gpuMonitor.getUsageHistory('gpu');
            const mainGpu = Utils.gpuMonitor.getMainGpu();
            if(!mainGpu) return usage;
            const mainPci = Utils.getPCI(mainGpu);
            return usage.filter(node => node.has(mainPci));
        }

        buildActivityBar() {
            if(this.activityBar) {
                this.remove_child(this.activityBar);
                Config.clear(this.activityBar);
                Utils.gpuMonitor.unlisten(this.activityBar);
                this.activityBar.destroy();
            }

            this.activityBar = new GpuActivityBars({
                numBars: 1,
                header: true,
                mini: true,
                width: 0.5,
            });
            Config.bind(
                'gpu-header-activity-bar',
                this.activityBar,
                'visible',
                Gio.SettingsBindFlags.GET
            );

            Utils.gpuMonitor.listen(
                this.activityBar,
                'gpuUpdate',
                this.updateActivityBar.bind(this)
            );
        }

        updateActivityBar(data?: Map<string, GenericGpuInfo>) {
            if(!this.visible) return;
            if(!Config.get_boolean('gpu-header-activity-bar')) return;

            const gpuData = this.getMainGpuData(data);
            if(!gpuData) return;

            if(!gpuData.activity || gpuData.activity.GFX === undefined)
                this.activityBar.setUsage([]);
            else this.activityBar.setUsage([{ percent: gpuData.activity.GFX }]);
        }

        buildActivityGraph() {
            if(this.activityGraph) {
                this.remove_child(this.activityGraph);
                Config.clear(this.activityGraph);
                Utils.gpuMonitor.unlisten(this.activityGraph);
                this.activityGraph.destroy();
            }

            {
                let graphWidth = Config.get_int('gpu-header-activity-graph-width');
                graphWidth = Math.max(10, Math.min(500, graphWidth));
                this.activityGraph = new GpuActivityGraph({ width: graphWidth, mini: true });
            }
            Config.bind(
                'gpu-header-activity-graph',
                this.activityGraph,
                'visible',
                Gio.SettingsBindFlags.GET
            );

            Config.connect(this.activityGraph, 'changed::gpu-header-activity-graph-width', () => {
                let graphWidth = Config.get_int('gpu-header-activity-graph-width');
                graphWidth = Math.max(10, Math.min(500, graphWidth));
                this.activityGraph.setWidth(graphWidth);
            });

            Utils.gpuMonitor.listen(
                this.activityGraph,
                'gpuUpdate',
                this.updateActivityGraph.bind(this)
            );
        }

        updateActivityGraph() {
            if(!this.visible) return;
            if(!Config.get_boolean('gpu-header-activity-graph')) return;
            this.activityGraph.setUsageHistory(this.getMainGpuHistory());
        }

        buildActivityPercentage() {
            this.activityPercentage = new St.Label({
                text: Utils.zeroStr + '%',
                styleClass: 'astra-monitor-header-percentage3',
                yAlign: Clutter.ActorAlign.CENTER,
            });
            Config.bind(
                'gpu-header-activity-percentage',
                this.activityPercentage,
                'visible',
                Gio.SettingsBindFlags.GET
            );

            Utils.gpuMonitor.listen(
                this.activityPercentage,
                'gpuUpdate',
                this.updateActivityPercentage.bind(this)
            );
        }

        updateActivityPercentage(data?: Map<string, GenericGpuInfo>) {
            if(!this.visible) return;
            if(!Config.get_boolean('gpu-header-activity-percentage')) return;

            if(!Utils.gpuMonitor.getMainGpu()) {
                this.activityPercentage.text = '-%';
                return;
            }

            const gpuData = this.getMainGpuData(data);
            if(!gpuData) return;

            if(!gpuData.activity || gpuData.activity.GFX === undefined)
                this.activityPercentage.text = Utils.zeroStr + '%';
            else this.activityPercentage.text = Math.round(gpuData.activity.GFX) + '%'; // Without rounding, it can show numbers like 3.456734% instead of wanted 3% or 4%
        }

        buildMemoryBar() {
            if(this.memoryBar) {
                this.remove_child(this.memoryBar);
                Config.clear(this.memoryBar);
                Utils.gpuMonitor.unlisten(this.memoryBar);
                this.memoryBar.destroy();
            }

            this.memoryBar = new GpuMemoryBars({
                layers: 1,
                header: true,
                mini: true,
                width: 0.5,
            });
            Config.bind(
                'gpu-header-memory-bar',
                this.memoryBar,
                'visible',
                Gio.SettingsBindFlags.GET
            );

            Utils.gpuMonitor.listen(this.memoryBar, 'gpuUpdate', this.updateMemoryBar.bind(this));
        }

        updateMemoryBar(data?: Map<string, GenericGpuInfo>) {
            if(!this.visible) return;
            if(!Config.get_boolean('gpu-header-memory-bar')) return;

            const gpuData = this.getMainGpuData(data);
            if(!gpuData) return;

            if(!gpuData.vram || gpuData.vram.percent === undefined) this.memoryBar.setUsage([]);
            else this.memoryBar.setUsage([{ percent: gpuData.vram.percent }]);
        }

        buildMemoryGraph() {
            if(this.memoryGraph) {
                this.remove_child(this.memoryGraph);
                Config.clear(this.memoryGraph);
                Utils.gpuMonitor.unlisten(this.memoryGraph);
                this.memoryGraph.destroy();
            }

            {
                let graphWidth = Config.get_int('gpu-header-memory-graph-width');
                graphWidth = Math.max(10, Math.min(500, graphWidth));
                this.memoryGraph = new GpuMemoryGraph({ width: graphWidth, mini: true });
            }
            Config.bind(
                'gpu-header-memory-graph',
                this.memoryGraph,
                'visible',
                Gio.SettingsBindFlags.GET
            );

            Config.connect(this.memoryGraph, 'changed::gpu-header-memory-graph-width', () => {
                let graphWidth = Config.get_int('gpu-header-memory-graph-width');
                graphWidth = Math.max(10, Math.min(500, graphWidth));
                this.memoryGraph.setWidth(graphWidth);
            });

            Utils.gpuMonitor.listen(
                this.memoryGraph,
                'gpuUpdate',
                this.updateMemoryGraph.bind(this)
            );
        }

        updateMemoryGraph() {
            if(!this.visible) return;
            if(!Config.get_boolean('gpu-header-memory-graph')) return;
            this.memoryGraph.setUsageHistory(this.getMainGpuHistory());
        }

        buildMemoryPercentage() {
            this.memoryPercentage = new St.Label({
                text: Utils.zeroStr + '%',
                styleClass: 'astra-monitor-header-percentage3',
                yAlign: Clutter.ActorAlign.CENTER,
            });
            Config.bind(
                'gpu-header-memory-percentage',
                this.memoryPercentage,
                'visible',
                Gio.SettingsBindFlags.GET
            );

            Utils.gpuMonitor.listen(
                this.memoryPercentage,
                'gpuUpdate',
                this.updateMemoryPercentage.bind(this)
            );
        }

        updateMemoryPercentage(data?: Map<string, GenericGpuInfo>) {
            if(!this.visible) return;
            if(!Config.get_boolean('gpu-header-memory-percentage')) return;

            if(!Utils.gpuMonitor.getMainGpu()) {
                this.memoryPercentage.text = '-%';
                return;
            }

            const gpuData = this.getMainGpuData(data);
            if(!gpuData) return;

            if(!gpuData.vram || gpuData.vram.percent === undefined)
                this.memoryPercentage.text = Utils.zeroStr + '%';
            else this.memoryPercentage.text = Math.round(gpuData.vram.percent) + '%';
        }

        update() {
            const data = this.getMainGpuHistory()[0];
            this.updateActivityBar(data);
            this.updateActivityGraph();
            this.updateActivityPercentage(data);
            this.updateMemoryBar(data);
            this.updateMemoryGraph();
            this.updateMemoryPercentage(data);
        }

        createTooltip() {
            this.tooltipMenu = new PopupMenu.PopupMenu(
                this,
                0.5,
                MenuBase.arrowAlignement
            ) as TooltipMenu;

            Main.uiGroup.add_child(this.tooltipMenu.actor);
            this.tooltipMenu.actor.add_style_class_name('astra-monitor-tooltip-menu');
            this.tooltipMenu.actor.xExpand = true;
            this.tooltipMenu.actor.hide();

            this.tooltipItem = new PopupMenu.PopupMenuItem('', {
                reactive: true,
                style_class: 'astra-monitor-tooltip-item',
            }) as TooltipItem;
            this.tooltipItem.actor.xExpand = true;
            this.tooltipItem.actor.xAlign = Clutter.ActorAlign.CENTER;
            this.tooltipItem.sensitive = true;
            this.tooltipMenu.addMenuItem(this.tooltipItem);

            Config.connect(this.tooltipMenu, 'changed::gpu-header-tooltip', () => {
                if(!Config.get_boolean('gpu-header-tooltip'))
                    this.tooltipMenu.close(AnimationUtils.getMenuParams(true));
            });

            Utils.gpuMonitor.listen(
                this.tooltipMenu,
                'gpuUpdate',
                (data: Map<string, GenericGpuInfo>) => {
                    if(!Config.get_boolean('gpu-header-tooltip')) return;

                    const values: string[] = [];

                    const gpuData = this.getMainGpuData(data);
                    if(!gpuData) return;

                    if(
                        Config.get_boolean('gpu-header-tooltip-activity-percentage') &&
                        gpuData.activity &&
                        gpuData.activity.GFX != null
                    ) {
                        values.push('GPU: ' + Math.round(gpuData.activity.GFX) + '%');
                    }

                    let vram = '';
                    if(
                        Config.get_boolean('gpu-header-tooltip-memory-percentage') &&
                        gpuData.vram &&
                        gpuData.vram.percent != null
                    ) {
                        vram += Math.round(gpuData.vram.percent) + '%';
                    }
                    if(
                        Config.get_boolean('gpu-header-tooltip-memory-value') &&
                        gpuData.vram &&
                        gpuData.vram.used != null
                    ) {
                        const value = Utils.formatBytes(gpuData.vram.used, 'kB-kiB', 3);
                        if(vram) vram += ` (${value})`;
                        else vram += value;
                    }
                    if(vram) values.push('VRAM: ' + vram);

                    if(values.length === 0) values.push('-');

                    this.tooltipItem.label.text = values.join(' | ');
                    const width = this.tooltipItem.get_preferred_width(-1)[1] + 30;
                    this.tooltipMenu.actor.set_width(width);
                }
            );
        }

        showTooltip() {
            if(!this.tooltipMenu) return;
            if(!Config.get_boolean('gpu-header-tooltip')) return;

            this.tooltipMenu.open(AnimationUtils.getMenuParams(false));
        }

        hideTooltip() {
            if(!this.tooltipMenu) return;
            if(!Config.get_boolean('gpu-header-tooltip')) return;
            this.tooltipMenu.close(AnimationUtils.getMenuParams(false));
        }

        override destroy() {
            Config.clear(this);
            Utils.gpuMonitor.unlisten(this);
            if(this.icon) {
                Config.clear(this.icon);
                Utils.gpuMonitor.unlisten(this.icon);
                this.icon.destroy();
                this.icon = undefined as any;
            }
            if(this.activityBar) {
                Config.clear(this.activityBar);
                Utils.gpuMonitor.unlisten(this.activityBar);
                this.activityBar.destroy();
                this.activityBar = undefined as any;
            }
            if(this.activityGraph) {
                Config.clear(this.activityGraph);
                Utils.gpuMonitor.unlisten(this.activityGraph);
                this.activityGraph.destroy();
                this.activityGraph = undefined as any;
            }
            if(this.activityPercentage) {
                Config.clear(this.activityPercentage);
                Utils.gpuMonitor.unlisten(this.activityPercentage);
                this.activityPercentage = undefined as any;
            }
            if(this.memoryBar) {
                Config.clear(this.memoryBar);
                Utils.gpuMonitor.unlisten(this.memoryBar);
                this.memoryBar.destroy();
                this.memoryBar = undefined as any;
            }
            if(this.memoryGraph) {
                Config.clear(this.memoryGraph);
                Utils.gpuMonitor.unlisten(this.memoryGraph);
                this.memoryGraph.destroy();
                this.memoryGraph = undefined as any;
            }
            if(this.memoryPercentage) {
                Config.clear(this.memoryPercentage);
                Utils.gpuMonitor.unlisten(this.memoryPercentage);
                this.memoryPercentage = undefined as any;
            }
            if(this.tooltipItem) {
                Config.clear(this.tooltipItem);
                Utils.gpuMonitor.unlisten(this.tooltipItem);
                this.tooltipItem.destroy();
                this.tooltipItem = undefined as any;
            }
            if(this.tooltipMenu) {
                Config.clear(this.tooltipMenu);
                Utils.gpuMonitor.unlisten(this.tooltipMenu);
                this.tooltipMenu.close(AnimationUtils.getMenuParams(false));
                Main.uiGroup.remove_child(this.tooltipMenu.actor);
                this.tooltipMenu.destroy();
                this.tooltipMenu = undefined as any;
            }

            super.destroy();
        }
    }
);
