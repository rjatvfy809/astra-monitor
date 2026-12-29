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
import NpuMenu from './npuMenu.js';
import NpuGraph from './npuGraph.js';
import NpuBars from './npuBars.js';
import MenuBase from '../menu.js';

type TooltipMenu = PopupMenu.PopupMenu & {
    actor: St.Widget;
};

type TooltipItem = PopupMenu.PopupMenuItem & {
    label: St.Label;
};

export default GObject.registerClass(
    class NpuHeader extends Header {
        protected icon!: St.Icon;
        protected bars!: InstanceType<typeof NpuBars>;
        protected graph!: InstanceType<typeof NpuGraph>;
        protected percentage!: St.Label;

        protected tooltipMenu!: TooltipMenu;
        protected tooltipItem!: TooltipItem;

        constructor() {
            super('NPU Header');

            this.buildIcon();
            this.buildGraph();
            this.buildBars();
            this.buildPercentage();

            this.addOrReorderIndicators();

            const menu = new NpuMenu(this, 0.5, MenuBase.arrowAlignement);
            this.setMenu(menu);

            Config.connect(
                this,
                'changed::npu-indicators-order',
                this.addOrReorderIndicators.bind(this)
            );
        }

        get showConfig() {
            return 'npu-header-show';
        }

        addOrReorderIndicators() {
            const indicators = Utils.getIndicatorsOrder('npu');

            let position = 0;
            for(const indicator of indicators) {
                let widget;
                switch(indicator) {
                    case 'icon':
                        widget = this.icon;
                        break;
                    case 'bar':
                        widget = this.bars;
                        break;
                    case 'graph':
                        widget = this.graph;
                        break;
                    case 'percentage':
                        widget = this.percentage;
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
            let iconSize = Config.get_int('npu-header-icon-size');
            iconSize = Math.max(8, Math.min(30, iconSize));
            this.icon = new St.Icon({
                fallbackGicon: Utils.getLocalIcon('am-npu-symbolic'),
                style: defaultStyle,
                iconSize: iconSize,
                yExpand: false,
                yAlign: Clutter.ActorAlign.CENTER,
                xAlign: Clutter.ActorAlign.CENTER,
            });

            const setIconName = () => {
                const iconCustom = Config.get_string('npu-header-icon-custom');
                if(iconCustom) this.icon.iconName = iconCustom;
                // @ts-expect-error gicon shouldn't be null, but we do have a fallback icon
                else this.icon.gicon = Utils.getLocalIcon('am-npu-symbolic');
            };
            setIconName();

            let baseColor = '';
            let alertColor = '';
            let alert = false;

            const updateIconColor = () => {
                if(alert) this.icon.style = defaultStyle + 'color:' + alertColor + ';';
                else if(baseColor) this.icon.style = defaultStyle + 'color:' + baseColor + ';';
                else this.icon.style = defaultStyle;
            };

            const setIconBaseColor = () => {
                baseColor = Config.get_string('npu-header-icon-color') || '';
                updateIconColor();
            };
            const setIconAlertColor = () => {
                alertColor = Config.get_string('npu-header-icon-alert-color') || '';
                updateIconColor();
            };

            setIconBaseColor();
            setIconAlertColor();

            Config.bind('npu-header-icon', this.icon, 'visible', Gio.SettingsBindFlags.GET);
            Config.bind('npu-header-icon-size', this.icon, 'icon_size', Gio.SettingsBindFlags.GET);
            Config.connect(this.icon, 'changed::npu-header-icon-custom', setIconName.bind(this));
            Config.connect(
                this.icon,
                'changed::npu-header-icon-color',
                setIconBaseColor.bind(this)
            );
            Config.connect(
                this.icon,
                'changed::npu-header-icon-alert-color',
                setIconAlertColor.bind(this)
            );

            Utils.npuMonitor.listen(this.icon, 'npuUsage', () => {
                if(!Config.get_boolean('npu-header-icon')) return;

                const threshold = Config.get_int('npu-header-percentage-icon-alert-threshold') || 0;
                const usage = Utils.npuMonitor.getCurrentValue('npuUsage');
                const isOver = threshold !== 0 && !!usage && usage.total >= threshold;

                if(alert !== isOver) {
                    alert = isOver;
                    updateIconColor();
                }
            });
        }

        buildBars() {
            this.bars = new NpuBars({
                numBars: 1,
                header: true,
                mini: true,
                width: 0.5,
            });
            Config.bind('npu-header-bars', this.bars, 'visible', Gio.SettingsBindFlags.GET);

            Utils.npuMonitor.listen(this.bars, 'npuUsage', this.updateBars.bind(this));
        }

        updateBars() {
            if(!this.visible) return;
            if(!Config.get_boolean('npu-header-bars')) return;

            this.bars.setUsage(Utils.npuMonitor.getCurrentValue('npuUsage'));
        }

        buildGraph() {
            let graphWidth = Config.get_int('npu-header-graph-width');
            graphWidth = Math.max(10, Math.min(500, graphWidth));
            this.graph = new NpuGraph({ width: graphWidth, mini: true });

            Config.bind('npu-header-graph', this.graph, 'visible', Gio.SettingsBindFlags.GET);

            Config.connect(this.graph, 'changed::npu-header-graph-width', () => {
                let width = Config.get_int('npu-header-graph-width');
                width = Math.max(10, Math.min(500, width));
                this.graph.setWidth(width);
            });

            Utils.npuMonitor.listen(this.graph, 'npuUsage', this.updateGraph.bind(this));
        }

        updateGraph() {
            if(!this.visible) return;
            if(!Config.get_boolean('npu-header-graph')) return;

            this.graph.setUsageHistory(Utils.npuMonitor.getUsageHistory('npuUsage'));
        }

        buildPercentage() {
            this.percentage = new St.Label({
                text: Utils.zeroStr + '%',
                styleClass: 'astra-monitor-header-percentage3',
                yAlign: Clutter.ActorAlign.CENTER,
            });
            Config.bind(
                'npu-header-percentage',
                this.percentage,
                'visible',
                Gio.SettingsBindFlags.GET
            );

            Utils.npuMonitor.listen(this.percentage, 'npuUsage', this.updatePercentage.bind(this));
        }

        updatePercentage() {
            if(!this.visible) return;
            if(!Config.get_boolean('npu-header-percentage')) return;

            const usage = Utils.npuMonitor.getCurrentValue('npuUsage');
            if(!usage) this.percentage.text = '-%';
            else this.percentage.text = usage.total.toFixed(0) + '%';
        }

        update() {
            this.updateBars();
            this.updateGraph();
            this.updatePercentage();
        }

        createTooltip() {
            this.tooltipMenu = new PopupMenu.PopupMenu(this, 0.5, St.Side.TOP) as TooltipMenu;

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

            Config.connect(this.tooltipMenu, 'changed::npu-header-tooltip', () => {
                if(!Config.get_boolean('npu-header-tooltip'))
                    this.tooltipMenu.close(AnimationUtils.getMenuParams(true));
            });

            Utils.npuMonitor.listen(this.tooltipMenu, 'npuUsage', () => {
                if(!Config.get_boolean('npu-header-tooltip')) return;

                const usage = Utils.npuMonitor.getCurrentValue('npuUsage');
                this.tooltipItem.label.text = usage ? Math.round(usage.total) + '%' : '-';

                const width = this.tooltipItem.get_preferred_width(-1)[1] + 30;
                this.tooltipMenu.actor.set_width(width);
            });
        }

        showTooltip() {
            if(!this.tooltipMenu) return;
            if(!Config.get_boolean('npu-header-tooltip')) return;

            this.tooltipMenu.open(AnimationUtils.getMenuParams(false));
        }

        hideTooltip() {
            if(!this.tooltipMenu) return;
            if(!Config.get_boolean('npu-header-tooltip')) return;

            this.tooltipMenu.close(AnimationUtils.getMenuParams(false));
        }

        override destroy() {
            Config.clear(this);
            Utils.npuMonitor.unlisten(this);

            if(this.icon) {
                Config.clear(this.icon);
                Utils.npuMonitor.unlisten(this.icon);
                this.icon.destroy();
                this.icon = undefined as any;
            }
            if(this.bars) {
                Config.clear(this.bars);
                Utils.npuMonitor.unlisten(this.bars);
                this.bars.destroy();
                this.bars = undefined as any;
            }
            if(this.graph) {
                Config.clear(this.graph);
                Utils.npuMonitor.unlisten(this.graph);
                this.graph.destroy();
                this.graph = undefined as any;
            }
            if(this.percentage) {
                Config.clear(this.percentage);
                Utils.npuMonitor.unlisten(this.percentage);
                this.percentage.destroy();
                this.percentage = undefined as any;
            }
            if(this.tooltipItem) {
                Config.clear(this.tooltipItem);
                Utils.npuMonitor.unlisten(this.tooltipItem);
                this.tooltipItem.destroy();
                this.tooltipItem = undefined as any;
            }
            if(this.tooltipMenu) {
                Config.clear(this.tooltipMenu);
                Utils.npuMonitor.unlisten(this.tooltipMenu);
                this.tooltipMenu.close(AnimationUtils.getMenuParams(true));
                Main.uiGroup.remove_child(this.tooltipMenu.actor);
                this.tooltipMenu.destroy();
                this.tooltipMenu = undefined as any;
            }

            super.destroy();
        }
    }
);
