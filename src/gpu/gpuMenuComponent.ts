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
import Pango from 'gi://Pango';
import GLib from 'gi://GLib';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import MenuBase from '../menu.js';
import Utils, { GpuInfo } from '../utils/utils.js';
import AnimationUtils from '../utils/animationUtils.js';
import Grid from '../grid.js';
import Config from '../config.js';
import { DisplayData, GenericGpuInfo } from '../gpu/gpuMonitor.js';
import GpuActivityBars from '../gpu/gpuActivityBars.js';
import GpuMemoryBars from '../gpu/gpuMemoryBars.js';

export type GpuComponentProps = {
    parent: InstanceType<typeof MenuBase>;
    title?: St.Label;
    compact?: boolean;
};

type InfoPopup = MenuBase & {
    updateData: (data: GenericGpuInfo) => void;
};

type DisplayKey =
    | 'productCode'
    | 'serialNumber'
    | 'manufacturerDate'
    | 'edidVersion'
    | 'displaySize'
    | 'nativeResolution'
    | 'refreshRate'
    | 'displayGamma'
    | 'displayType'
    | 'capabilities';

type DisplaysPopup = MenuBase & {
    displayContainers: {
        container: InstanceType<typeof Grid>;
        label: St.Label;
        status: St.Label;
        rows: Record<DisplayKey, { label: St.Label; value: St.Label }>;
    }[];
    updateData: (data: DisplayData[]) => void;
};

type ActivityPopup = MenuBase & {
    pipes: {
        grid: InstanceType<typeof Grid>;
        title: St.Label;
        bar: InstanceType<typeof GpuActivityBars>;
        barLabel: St.Label;
    }[];
    updateData: (data: GenericGpuInfo) => void;
};

type VramPopup = MenuBase & {
    pipes: {
        grid: InstanceType<typeof Grid>;
        title: St.Label;
        bar: InstanceType<typeof GpuActivityBars>;
        barLabel: St.Label;
        usedValue: St.Label;
        totalValue: St.Label;
    }[];
    updateData: (data: GenericGpuInfo) => void;
};

type TopProcess = {
    label: St.Label;
    value1: St.Label;
    value2: St.Label;
};

type TopProcessesPopup = MenuBase & {
    headers: St.Label[];
    processes: {
        values: St.Label[];
    }[];
    updateData: (data: GenericGpuInfo) => void;
};

type Sensor = {
    label: St.Label;
    value: St.Label;
};

type SensorsPopup = MenuBase & {
    categories: {
        name: St.Label;
        sensors: {
            icon: St.Icon;
            label: St.Label;
            value: St.Label;
        }[];
    }[];
    updateData: (data: GenericGpuInfo) => void;
};

type Section = {
    info: GpuInfo;
    uuid: string;
    infoPopup?: InfoPopup;
    displaysTitle?: St.Label;
    displaysPopup?: DisplaysPopup;
    activityPopup?: ActivityPopup;
    vramPopup?: VramPopup;
    topProcessesPopup?: TopProcessesPopup;
    sensorsPopup?: SensorsPopup;
    vram: {
        bar?: InstanceType<typeof GpuMemoryBars>;
        barLabel?: St.Label;
        usedLabel?: St.Label;
        totalLabel?: St.Label;
    };
    activity: {
        gfxBar?: InstanceType<typeof GpuActivityBars>;
        gfxBarLabel?: St.Label;
    };
};

const VENDOR_SPLIT_CHARACTERS = [
    ' ',
    '-',
    '_',
    '(',
    ')',
    '[',
    ']',
    '{',
    '}',
    ':',
    ';',
    ',',
    '.',
    '?',
    '!',
];

export default class GpuMenuComponent {
    private shown: boolean = false;

    private parent: InstanceType<typeof MenuBase>;
    private title: St.Label | undefined;
    private compact: boolean = false;

    public container!: InstanceType<typeof Grid>;
    private noGPULabel: St.Label | undefined;
    private loadingIcon: St.Icon | undefined;
    private displayUpdateTimer: number = 0;

    private topProcesses!: Map<string, TopProcess[]>;
    private mainSensors!: Map<string, Sensor[]>;

    private sections: Section[];

    constructor(params: GpuComponentProps) {
        this.parent = params.parent;
        if(params.compact) this.compact = params.compact;
        if(params.title) this.title = params.title;

        this.sections = [];
        this.topProcesses = new Map();
        this.mainSensors = new Map();

        this.init();
    }

    private init() {
        if(this.title) {
            this.title.text = _('GPU');
        }

        this.container = new Grid({ numCols: 2, styleClass: 'astra-monitor-menu-subgrid' });
        this.loadingIcon = new St.Icon({
            gicon: Utils.getLocalIcon('am-loading-symbolic'),
            fallbackIconName: 'dialog-information-symbolic',
            style: 'icon-size:1.3em;min-height:1.3em;',
            xExpand: true,
            xAlign: Clutter.ActorAlign.CENTER,
            yAlign: Clutter.ActorAlign.CENTER,
        });
        this.loadingIcon.set_pivot_point(0.5, 0.5);
        this.loadingIcon.hide();
        this.container.addToGrid(this.loadingIcon, 2);

        const populateGpuSections = (GPUsList: GpuInfo[]) => {
            if(!this.container || this.sections.length > 0) return;
            if(!GPUsList || GPUsList.length === 0) {
                if(this.noGPULabel) this.noGPULabel.text = _('No GPU found');
                return;
            }

            this.noGPULabel?.hide();
            if(GPUsList.length > 1 && this.title) this.title.text = _('GPUs');

            for(let i = 0; i < GPUsList.length; i++) {
                const gpu = GPUsList[i];
                const section = this.createSection(gpu);
                this.sections.push(section);
            }
        };

        const GPUsList = Utils.getGPUsList();
        if(!GPUsList || GPUsList.length === 0) {
            this.noGPULabel = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-label-warning',
                style: 'font-style:italic;',
            });

            Config.connect(this.noGPULabel, 'changed::gpu-data', () => {
                const gpus = Utils.getGPUsList();
                if(this.noGPULabel) this.noGPULabel.visible = !gpus || gpus.length === 0;
            });
            this.container.addToGrid(this.noGPULabel, 2);
            Utils.getGPUsListAsync()
                .then(populateGpuSections)
                .catch((e: any) => {
                    Utils.error('Error loading GPU menu', e);
                    if(this.noGPULabel) this.noGPULabel.text = _('No GPU found');
                });
        } else {
            populateGpuSections(GPUsList);
        }
    }

    private createSection(gpuInfo: GpuInfo): Section {
        const section: Section = {
            info: gpuInfo,
            uuid: Utils.getGpuUUID(gpuInfo),
            vram: {},
            activity: {},
        };

        const defaultStyle = 'max-width: 150px;';

        const grid = new Grid({ numCols: 1, styleClass: 'astra-monitor-menu-subgrid' });

        const infoButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
            xExpand: true,
        });
        const infoLabel = new St.Label({ text: Utils.getGPUModelName(gpuInfo) });
        infoButton.set_child(infoLabel);

        const infoPopup = this.createInfoPopup(infoButton, gpuInfo);
        section.infoPopup = infoPopup;

        infoButton.connect('enter-event', () => {
            infoButton.style = defaultStyle + this.parent.selectionStyle;
            if(infoPopup) infoPopup.open(AnimationUtils.getMenuParams(true));
        });

        infoButton.connect('leave-event', () => {
            infoButton.style = defaultStyle;
            if(infoPopup) infoPopup.close(AnimationUtils.getMenuParams(true));
        });
        grid.addToGrid(infoButton);

        //DISPLAYS
        const displaysButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
            xExpand: true,
        });

        const displaysGrid = new Grid({ numCols: 1 });
        displaysButton.set_child(displaysGrid);

        const displaysPopup = this.createDisplaysPopup(displaysButton, gpuInfo);
        section.displaysPopup = displaysPopup;

        displaysButton.connect('enter-event', () => {
            displaysButton.style = defaultStyle + this.parent.selectionStyle;
            if(displaysPopup) displaysPopup.open(AnimationUtils.getMenuParams(true));
        });

        displaysButton.connect('leave-event', () => {
            displaysButton.style = defaultStyle;
            if(displaysPopup) displaysPopup.close(AnimationUtils.getMenuParams(true));
        });
        grid.addToGrid(displaysButton);

        const displaysTitle = new St.Label({
            text: _('No Connected Display'),
            styleClass: 'astra-monitor-menu-header-small-centered',
            xExpand: true,
        });
        section.displaysTitle = displaysTitle;
        displaysGrid.addToGrid(displaysTitle);

        //ACTIVITY
        const activityButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
            xExpand: true,
        });

        const activityGrid = new Grid({ numCols: 1 });
        activityButton.set_child(activityGrid);

        const activityPopup = this.createActivityPopup(activityButton, gpuInfo);
        section.activityPopup = activityPopup;

        activityButton.connect('enter-event', () => {
            activityButton.style = defaultStyle + this.parent.selectionStyle;
            if(activityPopup) activityPopup.open(AnimationUtils.getMenuParams(true));
        });

        activityButton.connect('leave-event', () => {
            activityButton.style = defaultStyle;
            if(activityPopup) activityPopup.close(AnimationUtils.getMenuParams(true));
        });
        grid.addToGrid(activityButton);

        const activityTitle = new St.Label({
            text: _('Activity'),
            styleClass: 'astra-monitor-menu-header-small-centered',
        });
        activityGrid.addToGrid(activityTitle);

        // GFX Activity Bar
        {
            const barGrid = new Grid({
                styleClass: 'astra-monitor-menu-subgrid',
            });

            const bar = new GpuActivityBars({
                numBars: 1,
                width: 200 - 2,
                height: 0.8,
                mini: false,
                layout: 'horizontal',
                xAlign: Clutter.ActorAlign.START,
                style: 'margin-bottom:0;margin-right:0;border:solid 1px #555;',
            });
            barGrid.addToGrid(bar);

            const barUsagePercLabel = new St.Label({
                text: '0%',
                style: 'margin-left:0.3em;margin-right:0.3em;padding-top:2px;width:2.8em;font-size:0.8em;text-align:right;',
                yAlign: Clutter.ActorAlign.END,
            });
            barGrid.addToGrid(barUsagePercLabel);

            activityGrid.addToGrid(barGrid);

            section.activity.gfxBar = bar;
            section.activity.gfxBarLabel = barUsagePercLabel;
        }

        //VRAM
        const vramButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
            xExpand: true,
        });

        const vramGrid = new Grid({ numCols: 1 });
        vramButton.set_child(vramGrid);

        const vramPopup = this.createVramPopup(vramButton, gpuInfo);
        section.vramPopup = vramPopup;

        vramButton.connect('enter-event', () => {
            vramButton.style = defaultStyle + this.parent.selectionStyle;
            if(vramPopup) vramPopup.open(AnimationUtils.getMenuParams(true));
        });

        vramButton.connect('leave-event', () => {
            vramButton.style = defaultStyle;
            if(vramPopup) vramPopup.close(AnimationUtils.getMenuParams(true));
        });
        grid.addToGrid(vramButton);

        const vramTitle = new St.Label({
            text: _('VRAM'),
            styleClass: 'astra-monitor-menu-header-small-centered',
        });
        vramGrid.addToGrid(vramTitle);

        // Bar
        {
            const barGrid = new Grid({
                styleClass: 'astra-monitor-menu-subgrid',
            });

            const bar = new GpuMemoryBars({
                numBars: 1,
                width: 200 - 2,
                height: 0.8,
                mini: false,
                layout: 'horizontal',
                xAlign: Clutter.ActorAlign.START,
                style: 'margin-bottom:0;margin-right:0;border:solid 1px #555;',
            });
            barGrid.addToGrid(bar);

            const barUsagePercLabel = new St.Label({
                text: '0%',
                style: 'margin-left:0.3em;margin-right:0.3em;padding-top:2px;width:2.8em;font-size:0.8em;text-align:right;',
                yAlign: Clutter.ActorAlign.END,
            });
            barGrid.addToGrid(barUsagePercLabel);

            vramGrid.addToGrid(barGrid);

            section.vram.bar = bar;
            section.vram.barLabel = barUsagePercLabel;
        }

        // VRAM Labels
        {
            const vramContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                xExpand: true,
                style: 'margin-right:0;',
            });

            const usedContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                xExpand: true,
                style: 'margin-left:0;margin-right:0;',
            });

            const usedLabel = new St.Label({
                text: _('Used:'),
                styleClass: 'astra-monitor-menu-label',
                style: 'padding-right:0.15em;',
            });
            usedContainer.add_child(usedLabel);

            const usedValueLabel = new St.Label({
                text: '-',
                xExpand: true,
                styleClass: 'astra-monitor-menu-key-mid',
            });
            usedContainer.add_child(usedValueLabel);
            usedContainer.set_width(100);

            vramContainer.add_child(usedContainer);

            const totalContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                xExpand: true,
                style: 'margin-left:0;margin-right:0;',
            });

            const totalLabel = new St.Label({
                text: _('Total:'),
                styleClass: 'astra-monitor-menu-label',
                style: 'padding-right:0.15em;',
            });
            totalContainer.add_child(totalLabel);

            const totalValueLabel = new St.Label({
                text: '-',
                xExpand: true,
                styleClass: 'astra-monitor-menu-key-mid',
            });
            totalContainer.add_child(totalValueLabel);
            totalContainer.set_width(100);

            vramContainer.add_child(totalContainer);

            vramGrid.addToGrid(vramContainer);

            section.vram.usedLabel = usedValueLabel;
            section.vram.totalLabel = totalValueLabel;
        }

        // Top Processes
        const topProcessesButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
            xExpand: true,
        });

        const topProcessesGrid = new Grid({ numCols: 1 });
        topProcessesButton.set_child(topProcessesGrid);

        const topProcessesPopup = this.createTopProcessesPopup(topProcessesButton, gpuInfo);
        section.topProcessesPopup = topProcessesPopup;

        topProcessesButton.connect('enter-event', () => {
            topProcessesButton.style = defaultStyle + this.parent.selectionStyle;
            if(topProcessesPopup) topProcessesPopup.open(AnimationUtils.getMenuParams(true));
        });

        topProcessesButton.connect('leave-event', () => {
            topProcessesButton.style = defaultStyle;
            if(topProcessesPopup) topProcessesPopup.close(AnimationUtils.getMenuParams(true));
        });

        const topProcessesTitle = new St.Label({
            text: _('Top Processes'),
            styleClass: 'astra-monitor-menu-header-small-centered',
        });
        topProcessesGrid.addToGrid(topProcessesTitle);

        // Top Processes List
        {
            const listGrid = new Grid({
                numCols: 3,
                styleClass: 'astra-monitor-menu-subgrid',
            });

            const processes: TopProcess[] = [];

            const numProcesses = this.compact ? 3 : 5;
            for(let i = 0; i < numProcesses; i++) {
                const label = new St.Label({
                    text: '-',
                    styleClass: 'astra-monitor-menu-cmd-name',
                    xExpand: true,
                });
                listGrid.addToGrid(label);
                const value1 = new St.Label({
                    text: '-',
                    styleClass: 'astra-monitor-menu-cmd-usage',
                    xExpand: true,
                });
                listGrid.addToGrid(value1);
                const value2 = new St.Label({
                    text: '-',
                    styleClass: 'astra-monitor-menu-cmd-usage',
                    xExpand: true,
                });
                listGrid.addToGrid(value2);

                processes.push({ label, value1, value2 });
            }
            this.topProcesses.set(section.uuid, processes);
            topProcessesGrid.addToGrid(listGrid);
        }
        grid.addToGrid(topProcessesButton);

        // Sensors
        const sensorsButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
            xExpand: true,
        });

        const sensorsPopup = this.createSensorsPopup(sensorsButton, gpuInfo);
        section.sensorsPopup = sensorsPopup;

        sensorsButton.connect('enter-event', () => {
            sensorsButton.style = defaultStyle + this.parent.selectionStyle;
            if(sensorsPopup) sensorsPopup.open(AnimationUtils.getMenuParams(true));
        });

        sensorsButton.connect('leave-event', () => {
            sensorsButton.style = defaultStyle;
            if(sensorsPopup) sensorsPopup.close(AnimationUtils.getMenuParams(true));
        });

        const sensorsGrid = new Grid({ numCols: 1 });
        sensorsButton.set_child(sensorsGrid);

        const sensorsTitle = new St.Label({
            text: _('Sensors'),
            styleClass: 'astra-monitor-menu-header-small-centered',
        });
        sensorsGrid.addToGrid(sensorsTitle);

        // Main Sensors List
        {
            const listGrid = new Grid({
                numCols: 2,
                styleClass: 'astra-monitor-menu-subgrid',
            });

            const sensors: Sensor[] = [];

            const numSensors = this.compact ? 1 : 3;
            for(let i = 0; i < numSensors; i++) {
                const label = new St.Label({
                    text: '-',
                    styleClass: 'astra-monitor-menu-cmd-name',
                    xExpand: true,
                });
                listGrid.addToGrid(label);
                const value = new St.Label({
                    text: '-',
                    styleClass: 'astra-monitor-menu-cmd-usage',
                    xExpand: true,
                });
                listGrid.addToGrid(value);

                sensors.push({ label, value });
            }
            this.mainSensors.set(section.uuid, sensors);
            sensorsGrid.addToGrid(listGrid);
        }
        grid.addToGrid(sensorsButton);
        this.container.addToGrid(grid, 2);

        const updateMonitoredGPUs = () => {
            const monitoredGPUs = Utils.gpuMonitor.getMonitoredGPUs();

            let monitored = false;
            if(monitoredGPUs) {
                for(const gpu of monitoredGPUs) {
                    if(Utils.isSameGpu(gpu, gpuInfo)) {
                        monitored = true;
                        break;
                    }
                }
            }

            if(monitored) {
                activityButton.visible = true;
                vramButton.visible = true;
                topProcessesButton.visible = true;
                sensorsButton.visible = true;

                infoLabel.styleClass = 'astra-monitor-menu-label';
            } else {
                activityButton.visible = false;
                vramButton.visible = false;
                topProcessesButton.visible = false;
                sensorsButton.visible = false;

                if(Utils.themeStyle === 'light')
                    infoLabel.styleClass = 'astra-monitor-menu-unmonitored-light';
                else infoLabel.styleClass = 'astra-monitor-menu-unmonitored';
            }
        };
        updateMonitoredGPUs();

        Config.connect(this, 'changed::gpu-data', updateMonitoredGPUs);
        Config.connect(this, 'changed::theme-style', updateMonitoredGPUs);
        return section;
    }

    private createInfoPopup(sourceActor: St.Widget, gpuInfo: GpuInfo): InfoPopup {
        const popup = new MenuBase(sourceActor, 0.05) as InfoPopup;
        popup.addMenuSection(_('GPU info'));

        const GPUModelName = Utils.getGPUModelName(gpuInfo);

        popup.addToMenu(
            new St.Label({
                text: GPUModelName,
                styleClass: 'astra-monitor-menu-sub-header',
            }),
            2
        );

        popup.addToMenu(
            new St.Label({
                text: _('Name'),
                styleClass: 'astra-monitor-menu-sub-key',
            })
        );

        let vendor = gpuInfo.vendor;
        if(vendor.length > 50) {
            const lines = Utils.splitStringByLength(vendor, 50, VENDOR_SPLIT_CHARACTERS, 15);
            vendor = lines.join('\n');
        }
        popup.addToMenu(
            new St.Label({
                text: vendor,
            })
        );

        popup.addToMenu(
            new St.Label({
                text: _('Subsystem'),
                styleClass: 'astra-monitor-menu-sub-key',
            })
        );

        let model = gpuInfo.model;
        if(model.length > 50) {
            const lines = Utils.splitStringByLength(model, 50, VENDOR_SPLIT_CHARACTERS, 15);
            model = lines.join('\n');
        }
        popup.addToMenu(
            new St.Label({
                text: model,
            })
        );

        if(gpuInfo.vendorId) {
            const vendorNames = Utils.getVendorName('0x' + gpuInfo.vendorId);
            if(vendorNames[0] !== 'Unknown') {
                popup.addToMenu(
                    new St.Label({
                        text: _('Vendor'),
                        styleClass: 'astra-monitor-menu-sub-key',
                    })
                );
                popup.addToMenu(
                    new St.Label({
                        text: vendorNames.join(' / '),
                    })
                );
            }

            popup.addToMenu(
                new St.Label({
                    text: _('Vendor ID'),
                    styleClass: 'astra-monitor-menu-sub-key',
                })
            );
            popup.addToMenu(
                new St.Label({
                    text: gpuInfo.vendorId,
                })
            );
        }

        if(gpuInfo.productId) {
            popup.addToMenu(
                new St.Label({
                    text: _('Product ID'),
                    styleClass: 'astra-monitor-menu-sub-key',
                })
            );
            popup.addToMenu(
                new St.Label({
                    text: gpuInfo.productId,
                })
            );
        }

        popup.addToMenu(
            new St.Label({
                text: _('PCI'),
                styleClass: 'astra-monitor-menu-sub-key',
            })
        );

        const domain = gpuInfo.domain.split(':');
        if(domain.length === 2) {
            const pciLabel = new St.Label({ text: '' });
            pciLabel.clutterText.useMarkup = true;
            pciLabel.clutterText.set_markup(
                // eslint-disable-next-line no-irregular-whitespace
                `<span alpha="60%">${domain[0]}</span> : <b>${domain[1]}</b> : ${gpuInfo.bus} : <span font_scale="small-caps">${gpuInfo.slot}</span>`
            );
            popup.addToMenu(pciLabel);
        }

        if(gpuInfo.drivers && Array.isArray(gpuInfo.drivers) && gpuInfo.drivers.length > 0) {
            popup.addToMenu(
                new St.Label({
                    text: _('Drivers'),
                    styleClass: 'astra-monitor-menu-sub-key',
                })
            );
            popup.addToMenu(
                new St.Label({
                    text: gpuInfo.drivers.join(', '),
                })
            );
        }

        if(gpuInfo.modules && Array.isArray(gpuInfo.modules) && gpuInfo.modules.length > 0) {
            popup.addToMenu(
                new St.Label({
                    text: _('Modules'),
                    styleClass: 'astra-monitor-menu-sub-key',
                })
            );
            popup.addToMenu(
                new St.Label({
                    text: gpuInfo.modules.join(', '),
                })
            );
        }

        // Add spare labels for all other info
        const keyLables: St.Label[] = [];
        const valueLabels: St.Label[] = [];
        for(let i = 0; i < 25; i++) {
            const keyLabel = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-sub-key',
                visible: false,
            });

            keyLables.push(keyLabel);
            popup.addToMenu(keyLabel);

            const valueLabel = new St.Label({
                text: '',
                visible: false,
            });
            valueLabels.push(valueLabel);
            popup.addToMenu(valueLabel);
        }

        let otherInfoHash: unknown = null;
        const splitCharacters = [' ', '-', '(', ')', '[', ']', '{', '}', ';'];

        popup.updateData = (data: GenericGpuInfo) => {
            // check if it's cached data
            if(otherInfoHash === data.info.pipes) return;
            // check if it's the very same data
            if(Utils.deepEqual(otherInfoHash, data.info.pipes)) return;

            otherInfoHash = data.info.pipes;

            for(let i = 0; i < 25; i++) {
                const keyLabel = keyLables[i];
                const valueLabel = valueLabels[i];
                const pipe = data.info.pipes[i];

                if(!pipe) {
                    keyLabel.hide();
                    valueLabel.hide();
                    continue;
                }

                keyLabel.text = pipe?.name || '';
                keyLabel.show();

                let textData;
                if(pipe.data.length > 50 && !pipe.data.includes('\n')) {
                    const lines = Utils.splitStringByLength(pipe.data, 50, splitCharacters, 20);
                    textData = lines.join('\n');
                } else {
                    if(keyLabel.text.match(/^G*L[0-9]\sCache\b/)) {
                        textData = Utils.formatBytes(parseInt(pipe.data), 'kB-kiB', 4);
                    } else {
                        textData = pipe.data;
                    }
                }
                valueLabel.text = textData;
                valueLabel.show();
            }
        };
        return popup;
    }

    private createDisplaysPopup(sourceActor: St.Widget, gpuInfo: GpuInfo): DisplaysPopup {
        const popup = new MenuBase(sourceActor, 0.05) as DisplaysPopup;
        popup.addMenuSection(_('Displays'));

        const noDisplaysLabel = new St.Label({
            text: _('No displays found'),
            styleClass: 'astra-monitor-menu-label',
        });
        popup.addToMenu(noDisplaysLabel, 2);

        const grid = new Grid({
            numCols: 1,
            xExpand: true,
            xAlign: Clutter.ActorAlign.START,
        });
        popup.addToMenu(grid, 2);

        popup.displayContainers = [];

        for(let i = 0; i < 8; i++) {
            const displayContainer = new Grid({
                numCols: 2,
                xExpand: true,
                xAlign: Clutter.ActorAlign.FILL,
            });
            // Shown once the displays are known
            displayContainer.hide();
            const displayLabel = new St.Label({
                text: '',
                xAlign: Clutter.ActorAlign.CENTER,
                style: 'font-size:0.9em;max-width:250px;',
            });
            displayLabel.clutterText.useMarkup = true;
            displayContainer.addToGrid(displayLabel, 2);

            const horizontalLine = new St.Widget({
                reactive: false,
                xExpand: true,
                xAlign: Clutter.ActorAlign.FILL,
                style: 'height:1px;margin:0 8px;background-color:#888;opacity:0.5;',
            });
            displayContainer.addToGrid(horizontalLine, 2);

            grid.addToGrid(displayContainer, 2);

            const statusLabel = new St.Label({
                text: _('Status'),
                styleClass: 'astra-monitor-menu-sub-key',
                xExpand: true,
            });
            displayContainer.addToGrid(statusLabel);

            const statusValue = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-sub-value',
                style: 'width:250px;',
            });
            displayContainer.addToGrid(statusValue);

            const addRow = (text: string, params: Partial<St.Label.ConstructorProps> = {}) => {
                const label = new St.Label({
                    text,
                    styleClass: 'astra-monitor-menu-sub-key',
                    xExpand: true,
                });
                displayContainer.addToGrid(label);
                const value = new St.Label({
                    text: '',
                    styleClass: 'astra-monitor-menu-sub-value',
                    xExpand: true,
                    ...params,
                });
                displayContainer.addToGrid(value);
                return { label, value };
            };
            const rows = {
                productCode: addRow(_('Product Code')),
                serialNumber: addRow(_('Serial Number')),
                manufacturerDate: addRow(_('Manufacturer Date')),
                edidVersion: addRow(_('EDID Version')),
                displaySize: addRow(_('Display Size')),
                nativeResolution: addRow(_('Native Resolution')),
                refreshRate: addRow(_('Refresh Rate')),
                displayGamma: addRow(_('Display Gamma')),
                displayType: addRow(_('Display Type')),
                capabilities: addRow(_('Capabilities'), { style: 'max-width:250px;' }),
            };
            rows.capabilities.value.clutterText.set_line_wrap(true);
            rows.capabilities.value.clutterText.set_line_wrap_mode(Pango.WrapMode.WORD);

            popup.displayContainers.push({
                container: displayContainer,
                label: displayLabel,
                status: statusValue,
                rows,
            });
        }

        const uuid = Utils.getGpuUUID(gpuInfo);

        popup.updateData = (data: DisplayData[]) => {
            const displaysData = data.filter(d => d.uuid === uuid);
            noDisplaysLabel.visible = displaysData.length === 0;

            for(let i = 0; i < popup.displayContainers.length; i++) {
                const displayContainer = popup.displayContainers[i];
                const displayData = displaysData[i];

                displayContainer.container.visible = !!displayData;
                if(!displayData) continue;

                // LABEL
                const connector = `[<b><span color='grey'>${displayData.connector}</span></b>]`;
                const name = displayData.edid?.modelName || displayData.edid?.manufacturer;
                displayContainer.label.clutterText.set_markup(
                    name ? `${GLib.markup_escape_text(name, -1)} ${connector}` : connector
                );
                displayContainer.status.text = Utils.capitalize(displayData.status);

                if(displayData.enabled) {
                    displayContainer.status.text += ' - ' + _('Enabled');
                } else {
                    displayContainer.status.text += ' - ' + _('Disabled');
                }

                const rows = displayContainer.rows;
                const texts = this.getDisplayTexts(displayData);
                for(const key of Object.keys(rows) as DisplayKey[]) {
                    const text = texts[key];
                    rows[key].value.text = text ?? '';
                    rows[key].label.visible = !!text;
                    rows[key].value.visible = !!text;
                }
                rows.nativeResolution.label.text = texts.nativeResolution?.includes(',')
                    ? _('Native Resolutions')
                    : _('Native Resolution');
                rows.refreshRate.label.text = texts.refreshRate?.includes(',')
                    ? _('Refresh Rates')
                    : _('Refresh Rate');
            }
        };

        return popup;
    }

    private getDisplayTexts(display: DisplayData): Partial<Record<DisplayKey, string>> {
        const edid = display.edid;
        if(display.status === 'disconnected' || !edid) return {};

        const toHex = (value: number) => '0x' + value.toString(16).toUpperCase();
        const bdp = edid.bdp;
        const texts: Partial<Record<DisplayKey, string>> = {
            manufacturerDate: edid.manufactureDate,
            edidVersion: edid.edidVersion,
        };

        if(edid.productCode) texts.productCode = toHex(edid.productCode);
        if(edid.serialNumber) {
            texts.serialNumber =
                typeof edid.serialNumber === 'number'
                    ? toHex(edid.serialNumber)
                    : `${edid.serialNumber}`;
        }

        const resolutions = edid.timings.map(({ width, height }) => `${width} x ${height}`);
        texts.nativeResolution = Array.from(new Set(resolutions)).join(', ');

        const refreshRates = [
            ...edid.timings.map(timing => Math.round(timing.refreshRate)),
            ...edid.standardRefreshRates,
        ];
        texts.refreshRate = Array.from(new Set(refreshRates)).join(', ');

        if(bdp.maxHorImgSize && bdp.maxVertImgSize) {
            const inches = Math.hypot(bdp.maxHorImgSize, bdp.maxVertImgSize) / 2.54;
            texts.displaySize = `${inches.toFixed(1)}" - ${bdp.maxHorImgSize}cm x ${bdp.maxVertImgSize}cm`;
        }
        if(bdp.displayGamma) texts.displayGamma = bdp.displayGamma.toFixed(1);

        const displayTypes = bdp.digitalInput
            ? [
                  _('RGB 4:4:4'),
                  _('RGB 4:4:4 + YCrCb 4:4:4'),
                  _('RGB 4:4:4 + YCrCb 4:2:2'),
                  _('RGB 4:4:4 + YCrCb 4:4:4 + YCrCb 4:2:2'),
              ]
            : [_('Monochrome or Grayscale'), _('RGB color'), _('Non-RGB color')];
        texts.displayType = displayTypes[bdp.displayType];

        const capabilities: string[] = [];
        if(bdp.digitalInput) {
            capabilities.push(_('Digital Input'));
            if(bdp.vesaDfpCompatible) capabilities.push(_('VESA DFP'));
        } else {
            if(bdp.whiteSyncLevels)
                capabilities.push(_('White Sync Levels: ') + bdp.whiteSyncLevels);
            if(bdp.blankToBlack) capabilities.push(_('Blank to Black'));
            if(bdp.separateSyncSupported) capabilities.push(_('Separate Sync'));
            if(bdp.compositeSyncSupported) capabilities.push(_('Composite Sync'));
            if(bdp.syncOnGreen) capabilities.push(_('Sync on Green'));
            if(bdp.vsyncSerrated) capabilities.push(_('VSync Serrated'));
        }
        if(bdp.dpmsStandby) capabilities.push(_('DPMS Standby'));
        if(bdp.dpmsSuspend) capabilities.push(_('DPMS Suspend'));
        if(bdp.dpmsActiveOff) capabilities.push(_('DPMS Active Off'));
        if(bdp.standardSRgb) capabilities.push(_('Standard sRGB'));
        if(bdp.preferredTiming) capabilities.push(_('Preferred Timing'));
        if(bdp.gtfSupported) capabilities.push(_('GTF Supported'));
        texts.capabilities = capabilities.join(', ');

        return texts;
    }

    private createActivityPopup(sourceActor: St.Widget, _gpuInfo: GpuInfo): ActivityPopup {
        const popup = new MenuBase(sourceActor, 0.05) as ActivityPopup;
        popup.addMenuSection(_('Activity'));
        popup.pipes = [];

        for(let i = 0; i < 20; i++) {
            const title = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-header-small',
                visible: false,
            });
            popup.addToMenu(title, 2);

            const grid = new Grid({
                styleClass: 'astra-monitor-menu-subgrid',
            });
            grid.hide();

            const bar = new GpuActivityBars({
                numBars: 1,
                width: 200 - 2,
                height: 0.8,
                mini: false,
                layout: 'horizontal',
                xAlign: Clutter.ActorAlign.START,
                style: 'margin-left:0.3em;margin-bottom:0;margin-right:0;border:solid 1px #555;',
            });
            grid.addToGrid(bar);

            const barLabel = new St.Label({
                text: '-%',
                style: 'width:2.7em;font-size:0.8em;text-align:right;',
            });
            grid.addToGrid(barLabel);
            popup.addToMenu(grid, 2);

            popup.pipes.push({ grid, title, bar, barLabel });
        }

        popup.updateData = (data: GenericGpuInfo) => {
            const pipeCount = data.activity.pipes?.length || 0;
            for(let i = 0; i < 20; i++) {
                const pipe = popup.pipes[i];
                if(i < pipeCount) {
                    const pipeData = data.activity.pipes![i];
                    pipe.title.show();
                    pipe.grid.show();
                    pipe.title.text = pipeData.name;
                    pipe.bar.setUsage([{ percent: pipeData.percent }]);
                    pipe.barLabel.text = pipeData.percent.toFixed(0) + '%';
                } else {
                    pipe.title.hide();
                    pipe.grid.hide();
                }
            }
        };

        return popup;
    }

    private createVramPopup(sourceActor: St.Widget, _gpuInfo: GpuInfo): VramPopup {
        const popup = new MenuBase(sourceActor, 0.05) as VramPopup;
        popup.addMenuSection(_('VRAM'));
        popup.pipes = [];

        for(let i = 0; i < 10; i++) {
            const title = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-header-small',
                visible: false,
            });
            popup.addToMenu(title, 2);

            const grid = new Grid({
                styleClass: 'astra-monitor-menu-subgrid',
            });
            grid.hide();

            const bar = new GpuActivityBars({
                numBars: 1,
                width: 200 - 2,
                height: 0.8,
                mini: false,
                layout: 'horizontal',
                xAlign: Clutter.ActorAlign.START,
                style: 'margin-left:0.3em;margin-bottom:0;margin-right:0;border:solid 1px #555;',
            });
            grid.addToGrid(bar);

            const barLabel = new St.Label({
                text: '-%',
                style: 'width:2.7em;font-size:0.8em;text-align:right;',
            });
            grid.addToGrid(barLabel);

            const footerContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                xExpand: true,
                style: 'margin-left:0.15em;margin-right:0;',
            });

            const usedContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                xExpand: true,
                style: 'margin-left:0;margin-right:0;',
            });

            const usedLabel = new St.Label({
                text: _('Used:'),
                styleClass: 'astra-monitor-menu-label',
                style: 'padding-right:0.15em;',
            });
            usedContainer.add_child(usedLabel);

            const usedValue = new St.Label({
                text: '-',
                xExpand: true,
                styleClass: 'astra-monitor-menu-key-mid',
            });
            usedContainer.add_child(usedValue);
            usedContainer.set_width(100);

            footerContainer.add_child(usedContainer);

            const totalContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                xExpand: true,
                style: 'margin-left:0;margin-right:0;',
            });

            const totalLabel = new St.Label({
                text: _('Total:'),
                styleClass: 'astra-monitor-menu-label',
                style: 'padding-right:0.15em;',
            });
            totalContainer.add_child(totalLabel);

            const totalValue = new St.Label({
                text: '-',
                xExpand: true,
                styleClass: 'astra-monitor-menu-key-mid',
            });
            totalContainer.add_child(totalValue);
            totalContainer.set_width(100);

            footerContainer.add_child(totalContainer);

            grid.addToGrid(footerContainer, 2);

            popup.addToMenu(grid, 2);

            popup.pipes.push({ grid, title, bar, barLabel, usedValue, totalValue });
        }

        popup.updateData = (data: GenericGpuInfo) => {
            const pipeCount = data.vram.pipes?.length || 0;
            for(let i = 0; i < 10; i++) {
                const pipe = popup.pipes[i];
                if(i < pipeCount) {
                    const pipeData = data.vram.pipes![i];
                    pipe.title.show();
                    pipe.grid.show();
                    pipe.title.text = pipeData.name;
                    pipe.bar.setUsage([{ percent: pipeData.percent }]);
                    pipe.barLabel.text = pipeData.percent.toFixed(0) + '%';
                    pipe.usedValue.text = Utils.formatBytes(pipeData.used, 'kB-KB', 3);
                    pipe.totalValue.text = Utils.formatBytes(pipeData.total, 'kB-KB', 3);
                } else {
                    pipe.title.hide();
                    pipe.grid.hide();
                }
            }
        };

        return popup;
    }

    private createTopProcessesPopup(sourceActor: St.Widget, _gpuInfo: GpuInfo): TopProcessesPopup {
        const popup = new MenuBase(sourceActor, 0.05) as TopProcessesPopup;
        popup.addMenuSection(_('Top Processes'));
        popup.headers = [];
        popup.processes = [];

        const numProcesses = 10;
        const numValues = 10;

        const grid = new Grid({
            xExpand: true,
            xAlign: Clutter.ActorAlign.START,
            numCols: numValues,
            styleClass: 'astra-monitor-menu-subgrid',
        });

        // Headers
        for(let i = 0; i < numValues; i++) {
            const text = i === 0 ? _('Name') : '';
            const style = i === 0 ? 'min-width:10em;' : 'min-width:5.5em;';

            const header = new St.Label({
                text: text,
                styleClass: 'astra-monitor-menu-header-small-centered',
                style: style,
            });
            grid.addToGrid(header);
            popup.headers.push(header);
        }

        // Processes
        for(let i = 0; i < numProcesses; i++) {
            const values = [];
            for(let n = 0; n < numValues; n++) {
                const style =
                    n === 0
                        ? 'astra-monitor-menu-cmd-name'
                        : 'astra-monitor-menu-cmd-usage-centered';
                const lbl = new St.Label({
                    text: '-',
                    styleClass: style,
                    xExpand: true,
                    yAlign: Clutter.ActorAlign.CENTER,
                    visible: false,
                });
                grid.addToGrid(lbl);
                values.push(lbl);
            }
            popup.processes.push({ values });
        }
        popup.addToMenu(grid, 2);

        popup.updateData = (data: GenericGpuInfo) => {
            if(data.topProcesses.length > 0) {
                //Fill headers
                const processData = data.topProcesses[0];

                popup.headers[0].text = _('Name');

                for(let i = 1; i < numValues; i++) {
                    const pipe = processData.pipes[i - 1];
                    if(!pipe) {
                        popup.headers[i].hide();
                        continue;
                    }
                    popup.headers[i].show();
                    popup.headers[i].text = pipe.name;
                }
            }

            for(let processNum = 0; processNum < numProcesses; processNum++) {
                const processData = data.topProcesses[processNum];
                if(!processData) {
                    const process = popup.processes[processNum];
                    for(let i = 0; i < numValues; i++) {
                        process.values[i].hide();
                    }
                    continue;
                }

                const processValues = popup.processes[processNum].values;
                processValues[0].show();
                processValues[0].text = processData.name;

                for(let i = 1; i < numValues; i++) {
                    const pipe = processData.pipes[i - 1];
                    if(!pipe) {
                        processValues[i].text = '-';
                        processValues[i].hide();
                        continue;
                    }
                    processValues[i].show();

                    if(pipe.unit === '%') {
                        processValues[i].text = pipe.value.toFixed(0) + '%';
                    } else {
                        processValues[i].text = Utils.formatBytes(pipe.value, 'kB-KB', 4);
                    }
                }
            }
        };

        return popup;
    }

    private createSensorsPopup(sourceActor: St.Widget, _gpuInfo: GpuInfo): SensorsPopup {
        const popup = new MenuBase(sourceActor, 0.05) as SensorsPopup;
        popup.addMenuSection(_('Sensors'));
        popup.categories = [];

        const grid = new Grid({
            numCols: 3,
            xExpand: true,
            xAlign: Clutter.ActorAlign.START,
            styleClass: 'astra-monitor-menu-subgrid',
        });

        for(let i = 0; i < 6; i++) {
            const categoryLabel = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-sensors-category',
                xExpand: true,
                visible: false,
            });
            if(i > 0) grid.newLine();
            grid.addToGrid(categoryLabel, 3);

            const values = [];
            for(let k = 0; k < 10; k++) {
                //Icon
                const icon = new St.Icon({
                    styleClass: 'astra-monitor-menu-sensors-icon',
                    contentGravity: Clutter.ContentGravity.CENTER,
                    visible: false,
                });
                grid.addToGrid(icon);

                //Name
                const label = new St.Label({
                    text: '',
                    styleClass: 'astra-monitor-menu-sensors-label',
                    xExpand: true,
                    visible: false,
                });
                grid.addToGrid(label);

                //Value
                const value = new St.Label({
                    text: '-',
                    styleClass: 'astra-monitor-menu-sensors-key',
                    xExpand: true,
                    visible: false,
                });
                grid.addToGrid(value);
                values.push({ icon, label, value });
            }
            popup.categories.push({ name: categoryLabel, sensors: values });
        }
        popup.addToMenu(grid, 2);

        popup.updateData = (data: GenericGpuInfo) => {
            for(let i = 0; i < 6; i++) {
                const category = popup.categories[i];
                const categoryData = data.sensors.categories[i];

                if(!categoryData) {
                    category.name.hide();
                    for(let k = 0; k < 10; k++) {
                        const sensor = category.sensors[k];
                        sensor.icon.hide();
                        sensor.label.hide();
                        sensor.value.hide();
                    }
                    continue;
                } else {
                    category.name.show();
                    category.name.text = categoryData.name;
                }

                for(let k = 0; k < 10; k++) {
                    const sensor = category.sensors[k];
                    const sensorData = categoryData.sensors[k];

                    if(sensorData) {
                        sensor.icon.show();
                        sensor.label.show();
                        sensor.value.show();

                        const icon = Utils.unitToIcon(sensorData.unit);
                        if(icon.gicon) sensor.icon.gicon = icon.gicon;
                        sensor.icon.fallbackIconName = icon.fallbackIconName;

                        sensor.label.text = sensorData.name;

                        sensor.value.text = this.formatSensor(sensorData);
                    } else {
                        sensor.icon.hide();
                        sensor.label.hide();
                        sensor.value.hide();
                    }
                }
            }
        };

        return popup;
    }

    private formatSensor(sensor: { value: number | string; unit: string }): string {
        let { value, unit } = sensor;
        if(unit === 'C') unit = '°C';

        if(
            unit === '°C' &&
            typeof value === 'number' &&
            Config.get_string('sensors-temperature-unit') === 'fahrenheit'
        ) {
            value = Math.round(Utils.celsiusToFahrenheit(value) * 10) / 10;
            unit = '°F';
        }
        return unit ? `${value} ${unit}` : `${value}`;
    }

    public update(data?: Map<string, GenericGpuInfo>) {
        if(!this.container || !this.shown || !data) return;

        this.clear();

        for(const section of this.sections) {
            const gpuData: GenericGpuInfo | undefined = data.get(section.uuid);
            if(!gpuData) {
                // This update has no data for this GPU
                continue;
            }

            if(
                section.vram.bar &&
                gpuData.vram.percent !== undefined &&
                !Number.isNaN(gpuData.vram.percent)
            ) {
                section.vram.bar.setUsage([{ percent: gpuData.vram.percent }]);
                if(section.vram.barLabel)
                    section.vram.barLabel.text = gpuData.vram.percent.toFixed(0) + '%';
            }

            if(
                section.vram.usedLabel &&
                gpuData.vram.used !== undefined &&
                !Number.isNaN(gpuData.vram.used)
            ) {
                section.vram.usedLabel.text = Utils.formatBytes(gpuData.vram.used, 'kB-KB', 3);
            }

            if(
                section.vram.totalLabel &&
                gpuData.vram.total !== undefined &&
                !Number.isNaN(gpuData.vram.total)
            ) {
                section.vram.totalLabel.text = Utils.formatBytes(gpuData.vram.total, 'kB-KB', 3);
            }

            if(
                section.activity.gfxBar &&
                gpuData.activity.GFX !== undefined &&
                !Number.isNaN(gpuData.activity.GFX)
            ) {
                section.activity.gfxBar.setUsage([{ percent: gpuData.activity.GFX }]);
                if(section.activity.gfxBarLabel)
                    section.activity.gfxBarLabel.text = gpuData.activity.GFX.toFixed(0) + '%';
            }

            if(this.topProcesses) {
                const numProcesses = this.compact ? 3 : 5;
                for(let index = 0; index < numProcesses; index++) {
                    const topProcess = this.topProcesses.get(section.uuid)?.[index];
                    if(!topProcess) continue;

                    const topProcessData = gpuData.topProcesses[index];
                    if(!topProcessData) {
                        topProcess.label.text = '-';
                        topProcess.value1.text = '-';
                        topProcess.value2.text = '-';

                        if(gpuData.family === 'NVIDIA') {
                            topProcess.value2.hide();
                        }
                        continue;
                    }

                    topProcess.label.text = topProcessData.name;

                    const pipe0 = topProcessData.pipes[0];
                    if(!pipe0) {
                        topProcess.value1.text = '-';
                    } else {
                        if(pipe0.unit === '%')
                            topProcess.value1.text = pipe0.value.toFixed(0) + '%';
                        else topProcess.value1.text = Utils.formatBytes(pipe0.value, 'kB-KB', 3);
                    }

                    const pipe1 = topProcessData.pipes[1];
                    if(!pipe1) {
                        topProcess.value2.hide();
                    } else {
                        topProcess.value2.show();
                        if(pipe1.unit === '%')
                            topProcess.value2.text = pipe1.value.toFixed(0) + '%';
                        else topProcess.value2.text = Utils.formatBytes(pipe1.value, 'kB-KB', 3);
                    }
                }
            }

            if(this.mainSensors) {
                const numSensors = this.compact ? 1 : 3;
                for(let index = 0; index < numSensors; index++) {
                    const sensor = this.mainSensors.get(section.uuid)?.[index];
                    if(!sensor) continue;

                    sensor.label.text = '-';
                    sensor.value.text = '-';

                    if(!gpuData.sensors.list) continue;

                    const sensorData = gpuData.sensors.list[index];
                    if(!sensorData) continue;

                    sensor.label.text = sensorData.name;

                    sensor.value.text = this.formatSensor(sensorData);
                }
            }

            if(section.infoPopup) section.infoPopup.updateData(gpuData);
            if(section.activityPopup) section.activityPopup.updateData(gpuData);
            if(section.vramPopup) section.vramPopup.updateData(gpuData);
            if(section.topProcessesPopup) section.topProcessesPopup.updateData(gpuData);
            if(section.sensorsPopup) section.sensorsPopup.updateData(gpuData);
        }
    }

    public updateDisplays() {
        if(!this.shown || !this.container) return;

        let displaysData = Utils.gpuMonitor.getCurrentValue('displays') as DisplayData[] | null;
        if(!Array.isArray(displaysData)) return;

        displaysData = displaysData.filter(d => !d.connector.toLowerCase().includes('writeback'));

        for(const section of this.sections) {
            const displays = displaysData.filter(d => d.uuid === section.uuid);
            const connected = displays.filter(d => d.status === 'connected').length;

            if(section.displaysTitle) {
                section.displaysTitle.text =
                    displays.length > 0
                        ? _('%d/%d Displays Connected').format(connected, displays.length)
                        : _('No Connected Display');
            }

            if(section.displaysPopup) {
                section.displaysPopup.updateData(displays);
            }
        }
    }

    public onOpen() {
        if(!this.container) return;

        this.clear();
        this.shown = true;

        Utils.gpuMonitor.requestGpuDetails(this);
        Utils.gpuMonitor.listen(this, 'displays', this.updateDisplays.bind(this));

        if(Utils.gpuMonitor.hasFreshValue('gpu', Utils.gpuMonitor.updateFrequencyMs * 3)) {
            try {
                this.update(Utils.gpuMonitor.getCurrentValue('gpu'));
            } catch(e: any) {
                Utils.error('Error updating gpu menu', e);
            }
        } else if(this.loadingIcon && Utils.gpuMonitor.getMonitoredGPUs()?.length) {
            // Without monitored GPUs there's nothing to wait for
            MenuBase.startLoadingIcon(this.loadingIcon);
        }

        this.scheduleDisplayUpdate();
    }

    private scheduleDisplayUpdate() {
        this.cancelDisplayUpdate();
        const dueIn = Utils.gpuMonitor.dueIn;
        const openDelayMs = 100;
        if(dueIn >= 0 && dueIn - openDelayMs <= Utils.gpuMonitor.updateFrequencyMs / 2) return;

        this.displayUpdateTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, openDelayMs, () => {
            this.displayUpdateTimer = 0;
            if(this.shown) Utils.gpuMonitor.requestUpdate('displays');
            return GLib.SOURCE_REMOVE;
        });
    }

    private cancelDisplayUpdate() {
        if(this.displayUpdateTimer === 0) return;
        GLib.source_remove(this.displayUpdateTimer);
        this.displayUpdateTimer = 0;
    }

    public onClose() {
        this.shown = false;
        this.cancelDisplayUpdate();
        this.clear();
        Utils.gpuMonitor.releaseGpuDetails(this);
        Utils.gpuMonitor.unlisten(this, 'displays');
    }

    public clear() {
        if(this.loadingIcon) MenuBase.stopLoadingIcon(this.loadingIcon);
    }

    public destroy() {
        this.onClose();
        Config.clear(this);

        if(this.noGPULabel) Config.clear(this.noGPULabel);
        this.noGPULabel = undefined;

        if(this.sections) {
            for(const section of this.sections) {
                section.vram.bar?.destroy();
                section.vram.bar = undefined as any;

                section.activity.gfxBar?.destroy();
                section.activity.gfxBar = undefined as any;

                if(section.activityPopup) {
                    for(const pipe of section.activityPopup.pipes) {
                        pipe.bar?.destroy();
                        pipe.bar = undefined as any;
                    }
                    section.activityPopup.destroy();
                    section.activityPopup = undefined as any;
                }

                if(section.vramPopup) {
                    for(const pipe of section.vramPopup.pipes) {
                        pipe.bar?.destroy();
                        pipe.bar = undefined as any;
                    }
                    section.vramPopup.destroy();
                    section.vramPopup = undefined as any;
                }

                section.infoPopup?.destroy();
                section.infoPopup = undefined as any;

                section.displaysPopup?.destroy();
                section.displaysPopup = undefined as any;

                section.topProcessesPopup?.destroy();
                section.topProcessesPopup = undefined as any;

                section.sensorsPopup?.destroy();
                section.sensorsPopup = undefined as any;
            }
            this.sections = undefined as any;
        }

        this.topProcesses = undefined as any;
        this.mainSensors = undefined as any;

        this.container?.destroy();
        this.container = undefined as any;
        this.loadingIcon = undefined;
    }
}
