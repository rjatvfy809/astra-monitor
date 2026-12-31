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

import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import { gettext as _, pgettext } from 'resource:///org/gnome/shell/extensions/extension.js';
import MenuBase from '../menu.js';
import NetworkGraph from './networkGraph.js';
import Grid from '../grid.js';
import Utils, { InterfaceInfo, RouteInfo } from '../utils/utils.js';
import AnimationUtils from '../utils/animationUtils.js';
import Config from '../config.js';
import Signal from '../signal.js';
import NetworkMonitor, { NetworkWirelessInfo } from './networkMonitor.js';

type InterfaceDeviceInfo = {
    data: InterfaceInfo | null;
    container: InstanceType<typeof Grid>;
    icon: St.Icon;
    label: St.Label;
    label2: St.Label;
    uploadValueLabel: St.Label;
    uploadActivityIcon: St.Icon;
    downloadValueLabel: St.Label;
    downloadActivityIcon: St.Icon;
    wirelessButton: St.Button;
    wirelessLabel: St.Label;
};

type Row = { label: St.Label; value: St.Label };

/** Total transferred data of the whole network or of a single interface */
type TotalsPopup = MenuBase & {
    totals: Record<'upload' | 'download', Record<'bytes' | 'packets' | 'errors', St.Label>>;
};

type NetworkTotals = {
    totalBytesUploaded?: number;
    totalBytesDownloaded?: number;
    packetsUploaded?: number;
    packetsDownloaded?: number;
    errorsUpload?: number;
    errorsDownload?: number;
};

type TopProcess = {
    label: St.Label;
    description?: St.Label;
    upload: {
        container: St.Widget;
        value: St.Label;
        icon: St.Icon;
    };
    download: {
        container: St.Widget;
        value: St.Label;
        icon: St.Icon;
    };
};

type TopProcesses = {
    container: St.Widget;
    subSeparator?: St.Label;
    labels: TopProcess[];
    hoverButton: St.Button;
};

type TopProcessesPopup = MenuBase & {
    section?: St.Label;
    processes?: Map<number, TopProcess>;
};

type RouteKey =
    | 'metric'
    | 'device'
    | 'gateway'
    | 'type'
    | 'destination'
    | 'protocol'
    | 'scope'
    | 'flags';

type RoutesPopup = MenuBase & {
    routes: { title: St.Label; rows: Record<RouteKey, Row> }[];
};

type DeviceInfoKey =
    | 'name'
    | 'altnames'
    | 'ifindex'
    | 'address'
    | 'group'
    | 'speed'
    | 'duplex'
    | 'mtu'
    | 'txqlen'
    | 'linkType'
    | 'operstate'
    | 'qdisc'
    | 'parent';

type DeviceInfoPopup = MenuBase & {
    rows: Record<DeviceInfoKey, Row>;
};

type AddressKey = 'family' | 'local' | 'prefixlen' | 'broadcast' | 'scope';

type DeviceAddressesPopup = MenuBase & {
    addresses: { title: St.Label; rows: Record<AddressKey, Row> }[];
};

type WirelessKey = Exclude<keyof NetworkWirelessInfo, 'name'>;

type DeviceWirelessPopup = MenuBase & {
    rows: Record<WirelessKey, Row>;
};

const IDLE_ARROW_STYLE = 'color:rgba(255,255,255,0.5);';

// eslint-disable-next-line no-shadow
enum RefreshStatus {
    IDLE,
    REFRESHING,
    DONE,
}

export default class NetworkMenu extends MenuBase {
    private networkActivityPopup!: TotalsPopup;

    private graph!: InstanceType<typeof NetworkGraph>;
    private totalUploadSpeedValueLabel!: St.Label;
    private totalDownloadSpeedValueLabel!: St.Label;

    private topProcesses!: TopProcesses;
    private topProcessesPopup!: TopProcessesPopup;
    private privilegedTopProcesses: boolean = false;

    private publicIPLabel!: St.Label;
    private publicIPContainer!: St.Button;
    private publicIPv4!: {
        label: St.Label;
        value: St.Label;
    };
    private publicIpv6!: {
        label: St.Label;
        value1: St.Label;
        value2: St.Label;
        footerLabel: St.Label;
        refreshStatus: RefreshStatus;
        refreshTimer?: number;
    };

    private defaultRouteDevice!: St.Label;
    private defaultRouteGateway!: St.Label;
    private routesPopup!: RoutesPopup;

    private deviceSection!: InstanceType<typeof Grid>;
    private noDevicesLabel!: St.Label;

    private devices!: Map<string, InterfaceDeviceInfo>;
    private devicesInfoPopup!: Map<string, DeviceInfoPopup>;
    private devicesAddressesPopup!: Map<string, DeviceAddressesPopup>;
    private devicesTotalsPopup!: Map<string, TotalsPopup>;
    private devicesWirelessPopup!: Map<string, DeviceWirelessPopup>;

    private updateTimer: number = 0;
    private deviceListGeneration: number = 0;

    constructor(sourceActor: St.Widget, arrowAlignment: number, arrowSide: St.Side) {
        super(sourceActor, arrowAlignment, { name: 'Network Menu', arrowSide });

        this.addMenuSection(_('Network'));
        this.createActivitySection();
        this.createTopProcessesSection();
        this.createPublicIps();
        this.createRoutes();
        this.createDeviceList();

        this.addUtilityButtons();

        this.setStyle();
        Config.connect(this, 'changed::theme-style', this.setStyle.bind(this));
    }

    setStyle() {
        const lightTheme = Utils.themeStyle === 'light';

        const styleClass = lightTheme ? 'astra-monitor-menu-key-light' : 'astra-monitor-menu-key';
        this.totalUploadSpeedValueLabel.styleClass = styleClass;
        this.totalDownloadSpeedValueLabel.styleClass = styleClass;

        this.publicIPv4.value.styleClass = styleClass;
        this.publicIpv6.value1.styleClass = styleClass;
        this.publicIpv6.value2.styleClass = styleClass;

        this.defaultRouteGateway.styleClass = styleClass;
    }

    createActivitySection() {
        const defaultStyle = '';

        const hoverButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
        });

        const grid = new Grid({ styleClass: 'astra-monitor-menu-subgrid' });
        hoverButton.set_child(grid);

        //TODO: make width customizable!?
        this.graph = new NetworkGraph({
            width: 200 - 2 - 15,
            mini: false,
        });
        grid.addToGrid(this.graph, 2);

        const totalUploadSpeedLabel = new St.Label({
            text: _('Global Upload:'),
            xExpand: true,
            styleClass: 'astra-monitor-menu-label',
            style: 'margin-top:0.25em;',
        });
        grid.addToGrid(totalUploadSpeedLabel);

        this.totalUploadSpeedValueLabel = new St.Label({
            text: '-',
            xExpand: true,
        });
        grid.addToGrid(MenuBase.createLoadingValue(this.totalUploadSpeedValueLabel));

        const totalDownloadSpeedLabel = new St.Label({
            text: _('Global Download:'),
            xExpand: true,
            styleClass: 'astra-monitor-menu-label',
        });
        grid.addToGrid(totalDownloadSpeedLabel);

        this.totalDownloadSpeedValueLabel = new St.Label({
            text: '-',
            xExpand: true,
        });
        grid.addToGrid(MenuBase.createLoadingValue(this.totalDownloadSpeedValueLabel));

        this.networkActivityPopup = this.createTotalsPopup(
            hoverButton,
            _('Upload Activity'),
            _('Download Activity')
        );

        hoverButton.connect('enter-event', () => {
            hoverButton.style = defaultStyle + this.selectionStyle;
            if(this.networkActivityPopup)
                this.networkActivityPopup.open(AnimationUtils.getMenuParams(true));
        });

        hoverButton.connect('leave-event', () => {
            hoverButton.style = defaultStyle;
            if(this.networkActivityPopup)
                this.networkActivityPopup.close(AnimationUtils.getMenuParams(true));
        });

        this.addToMenu(hoverButton, 2);
    }

    /** Adds a line for each key: the text to show is set later by setRow */
    private addRows<K extends string>(popup: MenuBase, rows: [K, string][]): Record<K, Row> {
        const result: Partial<Record<K, Row>> = {};
        for(const [key, text] of rows) {
            const label = new St.Label({ text, styleClass: 'astra-monitor-menu-sub-key' });
            popup.addToMenu(label);
            const value = new St.Label({ text: '', style: 'text-align:left;' });
            popup.addToMenu(value);
            result[key] = { label, value };
        }
        return result as Record<K, Row>;
    }

    /** Hides the row when there is no text */
    private setRow(row: Row, text?: string | number) {
        const visible = !!text;
        row.value.text = visible ? text.toString() : '';
        row.label.visible = visible;
        row.value.visible = visible;
    }

    private createTotalsPopup(
        sourceActor: St.Widget,
        uploadTitle: string,
        downloadTitle: string
    ): TotalsPopup {
        const popup = new MenuBase(sourceActor, 0.05, { numCols: 2 }) as TotalsPopup;
        const addSection = (title: string) => {
            popup.addMenuSection(title);
            const rows = this.addRows(popup, [
                ['bytes', _('Total')],
                ['packets', _('Packets')],
                ['errors', _('Errors/Dropped')],
            ]);
            return {
                bytes: rows.bytes.value,
                packets: rows.packets.value,
                errors: rows.errors.value,
            };
        };
        popup.totals = { upload: addSection(uploadTitle), download: addSection(downloadTitle) };
        return popup;
    }

    private updateTotals(popup: TotalsPopup | undefined, data?: NetworkTotals) {
        if(!popup) return;
        const { upload, download } = popup.totals;
        const formatBytes = (value?: number) =>
            value ? Utils.formatBytes(value, 'kB-KB', 3) : '-';
        const formatNumber = (value?: number) => (value ? Utils.formatHugeNumber(value) : '-');

        upload.bytes.text = formatBytes(data?.totalBytesUploaded);
        upload.packets.text = formatNumber(data?.packetsUploaded);
        upload.errors.text = formatNumber(data?.errorsUpload);
        download.bytes.text = formatBytes(data?.totalBytesDownloaded);
        download.packets.text = formatNumber(data?.packetsDownloaded);
        download.errors.text = formatNumber(data?.errorsDownload);
    }

    createTopProcessesSection() {
        const container = new Grid({ numCols: 1 });
        container.hide();

        const separator = this.addMenuSection(_('Top Processes'), false, false);
        separator.xExpand = true;

        separator.style = 'padding-top:0.15em;margin-bottom:0;padding-bottom:0;';

        const subSeparator = new St.Label({
            text: _('(click to show)'),
            styleClass: 'astra-monitor-menu-key-mid-center',
            xExpand: true,
        });

        const separatorGrid = new Grid({
            numCols: 1,
            styleClass: 'astra-monitor-menu-subgrid',
        });
        separatorGrid.addToGrid(separator);
        separatorGrid.addToGrid(subSeparator);

        const btnDefaultStyle = 'margin-top:0.1em;';

        const separatorButton = new St.Button({
            reactive: true,
            trackHover: true,
            xExpand: true,
            style: btnDefaultStyle,
        });
        separatorButton.set_child(separatorGrid);
        separatorButton.connect('clicked', () => {
            if(Utils.nethogsHasCapsCached() !== true) {
                Utils.networkMonitor.startNethogs(true).catch((e: any) => {
                    Utils.error('Error starting NetHogs', e);
                });
            }
        });

        separatorButton.connect('enter-event', () => {
            separatorButton.style = btnDefaultStyle + this.selectionStyle;
        });

        separatorButton.connect('leave-event', () => {
            separatorButton.style = btnDefaultStyle;
        });

        container.addToGrid(separatorButton);

        const defaultStyle = '';

        const hoverButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
        });
        hoverButton.hide();

        const grid = new Grid({ numCols: 3, styleClass: 'astra-monitor-menu-subgrid' });

        const labels = [];

        //TODO: allow to customize number of processes to show in the menu
        const numProcesses = 3;
        for(let i = 0; i < numProcesses; i++) {
            const label = new St.Label({
                text: '-',
                styleClass: 'astra-monitor-menu-cmd-name',
                style: 'max-width:85px;',
                xExpand: true,
            });
            grid.addToGrid(MenuBase.createLoadingValue(label));

            // UPLOAD
            const uploadContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                style: 'margin-left:0;margin-right:0;width:5.5em;',
            });

            const uploadActivityIcon = new St.Icon({
                gicon: Utils.getLocalIcon('am-up-symbolic'),
                fallbackIconName: 'go-up-symbolic',
                styleClass: 'astra-monitor-menu-icon-mini',
                style: IDLE_ARROW_STYLE,
            });
            uploadContainer.add_child(uploadActivityIcon);

            const uploadValue = new St.Label({
                text: '-',
                styleClass: 'astra-monitor-menu-cmd-usage',
                xExpand: true,
            });
            uploadContainer.add_child(uploadValue);

            grid.addToGrid(uploadContainer);

            // DOWNLOAD
            const downloadContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                style: 'margin-left:0;margin-right:0;width:5.5em;',
            });

            const downloadActivityIcon = new St.Icon({
                gicon: Utils.getLocalIcon('am-down-symbolic'),
                fallbackIconName: 'go-down-symbolic',
                styleClass: 'astra-monitor-menu-icon-mini',
                style: IDLE_ARROW_STYLE,
            });
            downloadContainer.add_child(downloadActivityIcon);

            const downloadValue = new St.Label({
                text: '-',
                styleClass: 'astra-monitor-menu-cmd-usage',
                xExpand: true,
            });
            downloadContainer.add_child(downloadValue);

            grid.addToGrid(downloadContainer);

            labels.push({
                label,
                upload: {
                    container: uploadContainer,
                    value: uploadValue,
                    icon: uploadActivityIcon,
                },
                download: {
                    container: downloadContainer,
                    value: downloadValue,
                    icon: downloadActivityIcon,
                },
            });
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
        container.addToGrid(hoverButton);

        this.addToMenu(container, 2);

        this.topProcesses = {
            container,
            subSeparator,
            labels,
            hoverButton,
        };
        this.refreshNethogsCapsUi();
    }

    private refreshNethogsCapsUi() {
        const applyCaps = (hasCaps: boolean) => {
            if(!this.topProcesses) return;
            if(hasCaps) {
                this.privilegedTopProcesses = false;
                this.topProcesses.subSeparator?.hide();
                this.topProcesses.hoverButton.show();
                if(Utils.networkMonitor.isListeningFor('topProcesses')) {
                    Utils.networkMonitor.startNethogs().catch((e: any) => {
                        Utils.error('Error starting NetHogs', e);
                    });
                }
            } else if(!this.privilegedTopProcesses) {
                this.topProcesses.subSeparator?.show();
                this.topProcesses.hoverButton.hide();
            }
        };

        const cachedCaps = Utils.nethogsHasCapsCached();
        if(cachedCaps !== undefined) applyCaps(cachedCaps);

        // The capabilities may have been granted or lost since the last check
        Utils.nethogsHasCapsAsync()
            .then(hasCaps => {
                if(hasCaps !== cachedCaps) applyCaps(hasCaps);
            })
            .catch((e: any) => {
                Utils.error('Error checking NetHogs capabilities', e);
            });
    }

    private refreshNethogsAvailability() {
        Utils.hasNethogsAsync()
            .then(hasNethogs => {
                if(!this.topProcesses) return;
                if(!hasNethogs) {
                    this.topProcesses.container.hide();
                    return;
                }

                this.topProcesses.container.show();
                this.refreshNethogsCapsUi();
            })
            .catch((e: any) => {
                Utils.error('Error checking NetHogs availability', e);
            });
    }

    createTopProcessesPopup(sourceActor: St.Widget) {
        this.topProcessesPopup = new MenuBase(sourceActor, 0.05);
        this.topProcessesPopup.section = this.topProcessesPopup.addMenuSection(_('Top Processes'));
        this.topProcessesPopup.section.style = 'min-width:500px;';

        this.topProcessesPopup.processes = new Map();

        const grid = new Grid({
            xExpand: true,
            xAlign: Clutter.ActorAlign.START,
            numCols: 2,
            styleClass: 'astra-monitor-menu-subgrid',
        });

        for(let i = 0; i < NetworkMonitor.TOP_PROCESSES_LIMIT; i++) {
            // UPLOAD
            const uploadContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                style: 'margin-left:0;margin-right:0;width:6em;',
            });
            uploadContainer.hide();

            const uploadActivityIcon = new St.Icon({
                gicon: Utils.getLocalIcon('am-up-symbolic'),
                fallbackIconName: 'go-up-symbolic',
                styleClass: 'astra-monitor-menu-icon-mini',
                style: IDLE_ARROW_STYLE,
            });
            uploadContainer.add_child(uploadActivityIcon);

            const uploadValue = new St.Label({
                text: '-',
                styleClass: 'astra-monitor-menu-cmd-usage',
                xExpand: true,
            });
            uploadContainer.add_child(uploadValue);

            grid.addGrid(uploadContainer, 0, i * 2, 1, 1);

            // DOWNLOAD
            const downloadContainer = new St.Widget({
                layoutManager: new Clutter.GridLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                }),
                style: 'margin-left:0;margin-right:0;width:6em;',
            });
            downloadContainer.hide();

            const downloadActivityIcon = new St.Icon({
                gicon: Utils.getLocalIcon('am-down-symbolic'),
                fallbackIconName: 'go-down-symbolic',
                styleClass: 'astra-monitor-menu-icon-mini',
                style: IDLE_ARROW_STYLE,
            });
            downloadContainer.add_child(downloadActivityIcon);

            const downloadValue = new St.Label({
                text: '-',
                styleClass: 'astra-monitor-menu-cmd-usage',
                xExpand: true,
            });
            downloadContainer.add_child(downloadValue);

            grid.addGrid(downloadContainer, 0, i * 2 + 1, 1, 1);

            const label = new St.Label({
                text: '-',
                styleClass: 'astra-monitor-menu-cmd-name-full',
            });
            grid.addGrid(label, 1, i * 2, 1, 1);
            label.hide();

            const description = new St.Label({
                text: '-',
                styleClass: 'astra-monitor-menu-cmd-description',
            });
            grid.addGrid(description, 1, i * 2 + 1, 1, 1);
            description.hide();

            this.topProcessesPopup.processes.set(i, {
                label,
                description,
                upload: {
                    container: uploadContainer,
                    value: uploadValue,
                    icon: uploadActivityIcon,
                },
                download: {
                    container: downloadContainer,
                    value: downloadValue,
                    icon: downloadActivityIcon,
                },
            });
        }

        this.topProcessesPopup.addToMenu(grid, 2);
    }

    createPublicIps() {
        this.publicIPLabel = this.addMenuSection(_('Public IP'));

        const defaultStyle = '';

        this.publicIPContainer = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
        });

        const grid = new Grid({ styleClass: 'astra-monitor-menu-subgrid' });
        this.publicIPContainer.set_child(grid);

        const publicIPv4Label = new St.Label({
            text: _('Public IPv4:'),
            xExpand: true,
            styleClass: 'astra-monitor-menu-label',
            style: '',
        });
        grid.addToGrid(publicIPv4Label);

        const publicIPv4Value = new St.Label({
            text: '-',
            xExpand: true,
        });
        grid.addToGrid(MenuBase.createLoadingValue(publicIPv4Value));

        this.publicIPv4 = {
            label: publicIPv4Label,
            value: publicIPv4Value,
        };

        const publicIpv6Grid = new Grid({ styleClass: 'astra-monitor-menu-subgrid', numCols: 2 });

        const publicIpv6Label = new St.Label({
            text: _('Public IPv6:'),
            xExpand: true,
            styleClass: 'astra-monitor-menu-label',
        });
        publicIpv6Grid.addGrid(publicIpv6Label, 1, 1, 1, 2);

        const publicIpv6Value1 = new St.Label({
            text: '-',
            xExpand: true,
            style: 'font-size: 1em;',
        });
        publicIpv6Grid.addGrid(MenuBase.createLoadingValue(publicIpv6Value1), 2, 1, 1, 1);

        const publicIpv6Value2 = new St.Label({
            text: '-',
            xExpand: true,
            style: 'font-size: 1em;',
        });
        publicIpv6Grid.addGrid(publicIpv6Value2, 2, 2, 1, 1);

        grid.addToGrid(publicIpv6Grid, 2);

        const footerLabel = new St.Label({
            text: '',
            styleClass: 'astra-monitor-menu-key-mid-center',
        });
        grid.addToGrid(footerLabel, 2);

        this.publicIpv6 = {
            label: publicIpv6Label,
            value1: publicIpv6Value1,
            value2: publicIpv6Value2,
            footerLabel: footerLabel,
            refreshStatus: RefreshStatus.IDLE,
        };

        Signal.connect(this.publicIPContainer, 'enter-event', () => {
            this.publicIPContainer.style = defaultStyle + this.selectionStyle;
        });

        Signal.connect(this.publicIPContainer, 'leave-event', () => {
            this.publicIPContainer.style = defaultStyle;
        });

        Signal.connect(this.publicIPContainer, 'clicked', () => {
            if(this.publicIpv6.refreshStatus !== RefreshStatus.IDLE) return;
            this.publicIpv6.refreshStatus = RefreshStatus.REFRESHING;
            this.updateIpsFooterLabel();
            Utils.networkMonitor.updatePublicIps(true);
        });

        this.addToMenu(this.publicIPContainer, 2);
    }

    updateIpsFooterLabel() {
        const seconds = Utils.networkMonitor.secondsSinceLastIpsUpdate;

        let lastUpdate = _('Updated a long time ago');
        if(seconds < 15) lastUpdate = _('Updated a few seconds ago');
        else if(seconds < 45) lastUpdate = _('Updated less than a minute ago');
        else if(seconds < 90) lastUpdate = _('Updated about a minute ago');
        else if(seconds < 150) lastUpdate = _('Updated about 2 minutes ago');
        else if(seconds < 330) lastUpdate = _('Updated about 5 minutes ago');
        else if(seconds < 600) lastUpdate = _('Updated more than 5 minutes ago');

        let refreshStatus = _('Click to refresh');
        if(this.publicIpv6.refreshStatus === RefreshStatus.REFRESHING)
            refreshStatus = _('Refreshing...');
        else if(this.publicIpv6.refreshStatus === RefreshStatus.DONE) refreshStatus = _('Done');

        this.publicIpv6.footerLabel.text = lastUpdate + ' - ' + refreshStatus;
    }

    createRoutes() {
        this.addMenuSection(_('Default Routes'));

        const defaultStyle = '';

        const hoverButton = new St.Button({
            reactive: true,
            trackHover: true,
            style: defaultStyle,
        });

        const grid = new Grid({ styleClass: 'astra-monitor-menu-subgrid' });
        hoverButton.set_child(grid);

        this.defaultRouteDevice = new St.Label({
            text: '',
            xExpand: true,
            styleClass: 'astra-monitor-menu-label',
            style: 'margin-top:0.25em;',
        });
        grid.addToGrid(this.defaultRouteDevice);

        this.defaultRouteGateway = new St.Label({
            text: '-',
            xExpand: true,
        });
        grid.addToGrid(MenuBase.createLoadingValue(this.defaultRouteGateway));

        this.createRoutesPopup(hoverButton);

        hoverButton.connect('enter-event', () => {
            hoverButton.style = defaultStyle + this.selectionStyle;

            if(this.routesPopup) this.routesPopup.open(AnimationUtils.getMenuParams(true));
        });

        hoverButton.connect('leave-event', () => {
            hoverButton.style = defaultStyle;

            if(this.routesPopup) this.routesPopup.close(AnimationUtils.getMenuParams(true));
        });

        this.addToMenu(hoverButton, 2);
    }

    createRoutesPopup(sourceActor: St.Widget) {
        this.routesPopup = new MenuBase(sourceActor, 0.05, { numCols: 2 }) as RoutesPopup;
        this.routesPopup.routes = [];

        for(let i = 0; i < 5; i++) {
            const title = new St.Label({
                text: _('Route') + ` ${i}`,
                styleClass: 'astra-monitor-menu-header-centered',
                xExpand: true,
            });
            this.routesPopup.addToMenu(title, 2);

            const rows = this.addRows<RouteKey>(this.routesPopup, [
                ['metric', _('Metric')],
                ['device', _('Device')],
                ['gateway', _('Gateway')],
                ['type', _('Type')],
                ['destination', _('Destination')],
                ['protocol', _('Protocol')],
                ['scope', _('Scope')],
                ['flags', _('Flags')],
            ]);
            this.routesPopup.routes.push({ title, rows });
        }
    }

    private updateRoutesPopup(routes: RouteInfo[]) {
        for(const [i, { title, rows }] of this.routesPopup.routes.entries()) {
            const route = routes[i];
            title.visible = !!route;

            this.setRow(rows.metric, route && (route.metric?.toString() ?? '0'));
            this.setRow(rows.device, route && (route.device ?? '-'));
            this.setRow(rows.gateway, route && (route.gateway ?? '-'));
            this.setRow(rows.type, route && (route.type ?? '-'));
            this.setRow(rows.destination, route && (route.destination ?? '-'));
            this.setRow(rows.protocol, route && (route.protocol ?? '-'));
            this.setRow(rows.scope, route && (route.scope ?? '-'));
            this.setRow(rows.flags, route?.flags?.join(', '));
        }
    }

    createDeviceList() {
        if(this.deviceSection === undefined) {
            this.addMenuSection(_('Interfaces'));

            this.deviceSection = new Grid({ styleClass: 'astra-monitor-menu-subgrid' });
            this.noDevicesLabel = new St.Label({
                text: _('No network interface found'),
                styleClass: 'astra-monitor-menu-label-warning',
                style: 'font-style:italic;',
            });
            this.deviceSection.addToGrid(this.noDevicesLabel, 2);
            this.devices = new Map();
            this.devicesInfoPopup = new Map();
            this.devicesAddressesPopup = new Map();
            this.devicesTotalsPopup = new Map();
            this.devicesWirelessPopup = new Map();
            this.addToMenu(this.deviceSection, 2);

            Config.connect(this, 'changed::network-ignored', this.updateDeviceList.bind(this));
            Config.connect(
                this,
                'changed::network-ignored-regex',
                this.updateDeviceList.bind(this)
            );
        }
    }

    async updateDeviceList() {
        if(!this.isOpen) return;

        const generation = ++this.deviceListGeneration;
        const devices = await Utils.getNetworkInterfacesAsync();
        if(!this.isOpen || generation !== this.deviceListGeneration) return;

        //filter ignored devices
        const ignoredDevices = Config.get_json('network-ignored');
        if(ignoredDevices && Array.isArray(ignoredDevices) && ignoredDevices.length > 0) {
            for(const id of ignoredDevices) {
                if(devices.has(id)) devices.delete(id);
            }
        }

        const ignoredRegex = Config.get_string('network-ignored-regex');
        if(ignoredRegex) {
            try {
                const regex = new RegExp(`^${ignoredRegex}$`, 'i');
                for(const [id, device] of devices.entries()) {
                    if(regex.test(device.name)) devices.delete(id);
                }
            } catch(e) {
                //Not a valid regex
            }
        }

        this.noDevicesLabel.visible = devices.size === 0;

        // remove all devices that are not present anymore
        for(const [id, device] of this.devices.entries()) {
            if(!devices.has(id)) {
                this.devicesInfoPopup.get(id)?.close(AnimationUtils.getMenuParams(true));
                this.devicesInfoPopup.get(id)?.destroy();
                this.devicesInfoPopup.delete(id);

                this.devicesAddressesPopup.get(id)?.close(AnimationUtils.getMenuParams(true));
                this.devicesAddressesPopup.get(id)?.destroy();
                this.devicesAddressesPopup.delete(id);

                this.devicesTotalsPopup.get(id)?.close(AnimationUtils.getMenuParams(true));
                this.devicesTotalsPopup.get(id)?.destroy();
                this.devicesTotalsPopup.delete(id);

                this.devicesWirelessPopup.get(id)?.close(AnimationUtils.getMenuParams(true));
                this.devicesWirelessPopup.get(id)?.destroy();
                this.devicesWirelessPopup.delete(id);

                device.container.destroy();
                this.devices.delete(id);
            }
        }

        // add new devices / update existing devices
        const idList = Array.from(devices.keys());

        // TODO: set main interface first

        for(const id of idList) {
            const deviceData = devices.get(id);

            let device;
            let infoPopup;
            let addressesPopup;

            if(!this.devices.has(id)) {
                device = this.createInterfaceDevice(id);
                this.deviceSection.addToGrid(device.container, 2);
                this.devices.set(id, device);
                this.devicesTotalsPopup.set(
                    id,
                    this.createTotalsPopup(device.container, _('Upload'), _('Download'))
                );
                this.devicesWirelessPopup.set(id, this.createDeviceWirelessPopup(device.container));
            } else {
                device = this.devices.get(id);
            }

            if(!device) continue;

            //Info Popup
            if(!this.devicesInfoPopup.has(id)) {
                infoPopup = this.createDeviceInfoPopup(device.container);
                this.devicesInfoPopup.set(id, infoPopup);
            } else {
                infoPopup = this.devicesInfoPopup.get(id);
            }
            if(!infoPopup) continue;

            //Addresses Popup
            if(!this.devicesAddressesPopup.has(id)) {
                addressesPopup = this.createDeviceAddressesPopup(device.container);
                this.devicesAddressesPopup.set(id, addressesPopup);
            } else {
                addressesPopup = this.devicesAddressesPopup.get(id);
            }
            if(!addressesPopup) continue;



            //Update device info
            if(!deviceData) continue;
            try {
                this.updateInterfaceDevice(
                    device,
                    infoPopup,
                    addressesPopup,
                    deviceData
                );
            } catch(e: any) {
                Utils.error('Error updating network interface device', e);
            }
        }

        this.updateWireless();
    }

    createInterfaceDevice(id: string): InterfaceDeviceInfo {
        const container = new Grid({
            xExpand: true,
            styleClass: 'astra-monitor-menu-subgrid',
            style: 'padding-top:0.3em;margin-bottom:0.3em;',
        });

        //Header Grid
        //{
        const headerGrid = new Grid({
            numCols: 2,
            styleClass: 'astra-monitor-menu-subgrid',
        });

        const nameGrid = new Grid({
            numCols: 2,
            styleClass: 'astra-monitor-menu-subgrid',
            style: 'margin-bottom:0;',
            yAlign: Clutter.ActorAlign.CENTER,
        });

        const nameButton = new St.Button({
            reactive: true,
            trackHover: true,
            xExpand: true,
            style: '',
        });
        nameButton.set_child(nameGrid);

        nameButton.connect('enter-event', () => {
            nameButton.style = this.selectionStyle;

            const popup = this.devicesInfoPopup.get(id);
            popup?.open(AnimationUtils.getMenuParams(true));
        });

        nameButton.connect('leave-event', () => {
            nameButton.style = '';

            const popup = this.devicesInfoPopup.get(id);
            popup?.close(AnimationUtils.getMenuParams(true));
        });
        headerGrid.addToGrid(nameButton);

        const icon = new St.Icon({
            styleClass: 'astra-monitor-menu-icon',
            style: 'padding-left:0.25em;',
            yAlign: Clutter.ActorAlign.CENTER,
        });
        nameGrid.addToGrid(icon);

        const label = new St.Label({
            text: '',
            styleClass: 'astra-monitor-menu-label',
            yAlign: Clutter.ActorAlign.CENTER,
        });
        nameGrid.addToGrid(label);

        const ipButton = new St.Button({
            reactive: true,
            trackHover: true,
            xExpand: true,
            style: '',
        });

        const label2 = new St.Label({
            text: '',
            xExpand: true,
            styleClass: 'astra-monitor-menu-key-mid',
        });
        ipButton.set_child(label2);

        ipButton.connect('enter-event', () => {
            ipButton.style = this.selectionStyle;

            const popup = this.devicesAddressesPopup.get(id);
            if(popup?.addresses[0].title.visible)
                popup.open(AnimationUtils.getMenuParams(true));
        });

        ipButton.connect('leave-event', () => {
            ipButton.style = '';

            const popup = this.devicesAddressesPopup.get(id);
            popup?.close(AnimationUtils.getMenuParams(true));
        });
        headerGrid.addToGrid(ipButton);

        container.addToGrid(headerGrid, 2);
        //}

        // Upload/Download Speed
        //{
        const rwButton = new St.Button({
            reactive: true,
            trackHover: true,
            xExpand: true,
            style: '',
        });

        const rwContainer = new St.Widget({
            layoutManager: new Clutter.GridLayout({ orientation: Clutter.Orientation.HORIZONTAL }),
            xExpand: true,
            style: 'margin-left:0;margin-right:0;',
        });
        rwButton.set_child(rwContainer);

        const uploadContainer = new St.Widget({
            layoutManager: new Clutter.GridLayout({ orientation: Clutter.Orientation.HORIZONTAL }),
            xExpand: true,
            style: 'margin-left:0;margin-right:0;',
        });

        const uploadLabel = new St.Label({
            text: pgettext('short for upload', 'U'),
            styleClass: 'astra-monitor-menu-label',
            style: 'padding-right:0.15em;',
        });
        uploadContainer.add_child(uploadLabel);

        const uploadActivityIcon = new St.Icon({
            gicon: Utils.getLocalIcon('am-up-symbolic'),
            fallbackIconName: 'network-transmit-symbolic',
            styleClass: 'astra-monitor-menu-icon-mini',
            style: IDLE_ARROW_STYLE,
        });
        uploadContainer.add_child(uploadActivityIcon);

        const uploadValueLabel = new St.Label({
            text: '-',
            xExpand: true,
            styleClass: 'astra-monitor-menu-key-mid',
        });
        uploadContainer.add_child(uploadValueLabel);
        uploadContainer.set_width(100);

        rwContainer.add_child(uploadContainer);

        const downloadContainer = new St.Widget({
            layoutManager: new Clutter.GridLayout({ orientation: Clutter.Orientation.HORIZONTAL }),
            xExpand: true,
            style: 'margin-left:0;margin-right:0;',
        });

        const downloadLabel = new St.Label({
            text: pgettext('short for download', 'D'),
            styleClass: 'astra-monitor-menu-label',
            style: 'padding-right:0.15em;',
        });
        downloadContainer.add_child(downloadLabel);

        const downloadActivityIcon = new St.Icon({
            gicon: Utils.getLocalIcon('am-down-symbolic'),
            fallbackIconName: 'network-receive-symbolic',
            styleClass: 'astra-monitor-menu-icon-mini',
            style: IDLE_ARROW_STYLE,
        });
        downloadContainer.add_child(downloadActivityIcon);

        const downloadValueLabel = new St.Label({
            text: '-',
            xExpand: true,
            styleClass: 'astra-monitor-menu-key-mid',
        });
        downloadContainer.add_child(downloadValueLabel);
        downloadContainer.set_width(100);

        rwContainer.add_child(downloadContainer);

        rwButton.connect('enter-event', () => {
            rwButton.style = this.selectionStyle;

            const popup = this.devicesTotalsPopup.get(id);
            popup?.open(AnimationUtils.getMenuParams(true));
        });

        rwButton.connect('leave-event', () => {
            rwButton.style = '';

            const popup = this.devicesTotalsPopup.get(id);
            popup?.close(AnimationUtils.getMenuParams(true));
        });

        container.addToGrid(rwButton, 2);
        //}

        const wirelessButtonStyle = 'margin-bottom:0.5em;';
        const wirelessButton = new St.Button({
            reactive: true,
            trackHover: true,
            xExpand: true,
            style: wirelessButtonStyle,
            visible: false,
        });

        const wirelessLabel = new St.Label({
            text: '',
            xExpand: true,
            styleClass: 'astra-monitor-menu-special',
            style: 'padding-right:0.15em;',
        });
        wirelessButton.set_child(wirelessLabel);

        wirelessButton.connect('enter-event', () => {
            wirelessButton.style = wirelessButtonStyle + this.selectionStyle;

            const popup = this.devicesWirelessPopup.get(id);
            popup?.open(AnimationUtils.getMenuParams(true));
        });

        wirelessButton.connect('leave-event', () => {
            wirelessButton.style = wirelessButtonStyle;

            const popup = this.devicesWirelessPopup.get(id);
            popup?.close(AnimationUtils.getMenuParams(true));
        });

        container.addToGrid(wirelessButton, 2);

        return {
            data: null,
            container,
            icon,
            label,
            label2,
            uploadValueLabel,
            uploadActivityIcon,
            downloadValueLabel,
            downloadActivityIcon,
            wirelessButton,
            wirelessLabel,
        };
    }

    createDeviceInfoPopup(sourceActor: St.Widget): DeviceInfoPopup {
        const popup = new MenuBase(sourceActor, 0.05, { numCols: 2 }) as DeviceInfoPopup;
        popup.addMenuSection(_('Info'));
        popup.rows = this.addRows<DeviceInfoKey>(popup, [
            ['name', _('Name')],
            ['altnames', _('Alt Names')],
            ['ifindex', _('Interface Index')],
            ['address', _('MAC Address')],
            ['group', _('Group')],
            ['speed', _('Speed')],
            ['duplex', _('Duplex')],
            ['mtu', _('MTU')],
            ['txqlen', _('Tx Queue Length')],
            ['linkType', _('Link Type')],
            ['operstate', _('Operative State')],
            ['qdisc', _('Qdisc')],
            ['parent', ''],
        ]);
        return popup;
    }

    createDeviceAddressesPopup(sourceActor: St.Widget): DeviceAddressesPopup {
        const popup = new MenuBase(sourceActor, 0.05, { numCols: 2 }) as DeviceAddressesPopup;
        popup.addresses = [];

        for(let i = 0; i < 10; i++) {
            const title = new St.Label({
                text: '',
                styleClass: 'astra-monitor-menu-header-centered',
                xExpand: true,
            });
            popup.addToMenu(title, 2);

            const rows = this.addRows<AddressKey>(popup, [
                ['family', _('Family')],
                ['local', _('Local')],
                ['prefixlen', _('Prefix Length')],
                ['broadcast', _('Broadcast')],
                ['scope', _('Scope')],
            ]);
            popup.addresses.push({ title, rows });
        }
        return popup;
    }

    createDeviceWirelessPopup(sourceActor: St.Widget): DeviceWirelessPopup {
        const popup = new MenuBase(sourceActor, 0.05, { numCols: 2 }) as DeviceWirelessPopup;
        popup.rows = this.addRows<WirelessKey>(popup, [
            ['IEEE', _('IEEE')],
            ['EESSID', _('SSID')],
            ['mode', _('Mode')],
            ['frequency', _('Frequency')],
            ['accessPoint', _('Access Point')],
            ['bitRate', _('Bit Rate')],
            ['txPower', _('TX Power')],
            ['linkQuality', _('Link Quality')],
            ['signalLevel', _('Signal Level')],
        ]);
        return popup;
    }

    updateInterfaceDevice(
        device: InterfaceDeviceInfo,
        infoPopup: DeviceInfoPopup,
        addressesPopup: DeviceAddressesPopup,
        deviceData: InterfaceInfo
    ) {
        device.data = deviceData;

        const icon = {
            gicon: Utils.getLocalIcon('am-network-symbolic'),
            fallbackIconName: 'network-wired-symbolic',
        };
        if(deviceData.name.startsWith('wlan') || deviceData.name.startsWith('wl')) {
            icon.gicon = Utils.getLocalIcon('am-wireless-symbolic');
            icon.fallbackIconName = 'network-wireless-symbolic';
        } else if(deviceData.name.startsWith('wwan') || deviceData.name.startsWith('ww')) {
            icon.fallbackIconName = 'network-cellular-symbolic';
        } else if(/^(tun|tap|wg)/.test(deviceData.name)) {
            icon.gicon = Utils.getLocalIcon('am-vpn-symbolic');
            icon.fallbackIconName = 'network-vpn-symbolic';
        } else if(deviceData.name.includes('br')) {
            icon.gicon = Utils.getLocalIcon('am-bridge-symbolic');
            icon.fallbackIconName = 'network-wired-symbolic';
        }

        if(icon.gicon) device.icon.gicon = icon.gicon;
        device.icon.fallbackIconName = icon.fallbackIconName;

        device.label.text = deviceData.name;

        let label2 = '';

        if(deviceData.addr_info && deviceData.addr_info.length > 0) {
            const addr = deviceData.addr_info[0];
            if(addr.local) label2 = addr.local;
        } else if(deviceData.altnames && deviceData.altnames.length > 0) {
            label2 = deviceData.altnames[0];
        }

        device.label2.text = label2;

        const rows = infoPopup.rows;
        this.setRow(rows.name, deviceData.name);
        this.setRow(rows.altnames, deviceData.altnames?.join(', '));
        this.setRow(rows.ifindex, deviceData.ifindex);
        this.setRow(rows.address, deviceData.address);
        this.setRow(rows.group, deviceData.group);
        this.setRow(rows.speed, deviceData.speed && `${deviceData.speed} Mb/s`);
        this.setRow(rows.duplex, deviceData.duplex);
        this.setRow(rows.mtu, deviceData.mtu);
        this.setRow(rows.txqlen, deviceData.txqlen);
        this.setRow(rows.linkType, deviceData.link_type);
        this.setRow(rows.operstate, deviceData.operstate);
        this.setRow(rows.qdisc, deviceData.qdisc);
        rows.parent.label.text = deviceData.parentbus ?? '';
        this.setRow(rows.parent, deviceData.parentbus && deviceData.parentdev);

        for(const [i, address] of addressesPopup.addresses.entries()) {
            const info = deviceData.addr_info?.[i];
            address.title.visible = !!info;
            address.title.text = `Address ${i + 1}` + (info?.label ? ` [${info.label}]` : '');

            this.setRow(address.rows.family, info?.family);
            this.setRow(address.rows.local, info?.local);
            this.setRow(address.rows.prefixlen, info?.prefixlen);
            this.setRow(address.rows.broadcast, info?.broadcast);
            this.setRow(address.rows.scope, info?.scope);
        }
    }

    override addUtilityButtons() {
        super.addUtilityButtons('network', box => {
            const button = new St.Button({ styleClass: 'button' });
            button.child = new St.Icon({
                gicon: Utils.getLocalIcon('am-network-symbolic'),
                fallbackIconName: 'network-wired-symbolic',
            });

            button.connect('clicked', () => {
                this.close(AnimationUtils.getMenuParams(true));
                try {
                    GLib.spawn_command_line_async('gnome-control-center network');
                } catch(e: any) {
                    Utils.error('Error opening the network settings', e);
                }
            });
            box.add_child(button);
        });
    }

    async onOpen() {
        this.updateFreshOrShowLoading(
            Utils.networkMonitor,
            'networkIO',
            'networkIO',
            this.showNetworkIOLoading.bind(this)
        );
        Utils.networkMonitor.listen(this, 'networkIO', this.update.bind(this, 'networkIO', false));

        this.updateFreshOrShowLoading(
            Utils.networkMonitor,
            'detailedNetworkIO',
            'detailedNetworkIO',
            this.clearDevices.bind(this)
        );
        Utils.networkMonitor.listen(
            this,
            'detailedNetworkIO',
            this.bindOpenUpdate(
                'detailedNetworkIO',
                this.update.bind(this, 'detailedNetworkIO', false)
            )
        );
        this.scheduleTwoSampleOpenUpdate('detailedNetworkIO', Utils.networkMonitor, () => {
            Utils.networkMonitor.requestUpdate('detailedNetworkIO');
        });

        this.updateFreshOrShowLoading(
            Utils.networkMonitor,
            'topProcesses',
            'topProcesses',
            this.clearTopProcesses.bind(this)
        );
        Utils.networkMonitor.listen(
            this,
            'topProcesses',
            this.update.bind(this, 'topProcesses', false)
        );
        Utils.networkMonitor.listen(
            this,
            'topProcessesStop',
            this.update.bind(this, 'topProcessesStop', false)
        );
        this.refreshNethogsAvailability();

        const publicIpsFresh =
            Utils.networkMonitor.secondsSinceLastIpsUpdate <= 60 * 5 * 3 &&
            (Utils.networkMonitor.getCurrentValue('publicIpv4Address') ||
                Utils.networkMonitor.getCurrentValue('publicIpv6Address'));
        if(publicIpsFresh) this.update('publicIps');
        else this.showPublicIpsLoading();
        Utils.networkMonitor.listen(this, 'publicIps', this.update.bind(this, 'publicIps', false));

        if(!publicIpsFresh && this.publicIpv6.refreshStatus === RefreshStatus.IDLE) {
            this.scheduleOwnUpdate('publicIps', () => {
                this.publicIpv6.refreshStatus = RefreshStatus.REFRESHING;
                this.updateIpsFooterLabel();
                Utils.networkMonitor.updatePublicIps(true);
            });
        }

        const routesFresh = this.updateFreshOrShowLoading(
            Utils.networkMonitor,
            'routes',
            'routes',
            this.showRoutesLoading.bind(this)
        );
        Utils.networkMonitor.listen(this, 'routes', this.update.bind(this, 'routes', false));
        if(routesFresh) {
            this.scheduleOwnUpdate('routes', () => {
                Utils.networkMonitor.requestUpdate('routes');
            });
        } else {
            Utils.networkMonitor.requestUpdate('routes');
        }

        if(this.canUseCachedValue(Utils.networkMonitor, 'wireless')) this.update('wireless', true);
        Utils.networkMonitor.listen(this, 'wireless', this.update.bind(this, 'wireless', false));
        this.scheduleOpenUpdate('wireless', Utils.networkMonitor, () => {
            Utils.networkMonitor.requestUpdate('wireless');
        });

        this.update('deviceList', true);
        if(!this.updateTimer) {
            this.updateTimer = GLib.timeout_add(
                GLib.PRIORITY_DEFAULT,
                Utils.networkMonitor.updateFrequency * 1000 * 2, // Halves the update frequency
                () => {
                    this.update('deviceList', true);
                    return true;
                }
            );
        }
    }

    onClose() {
        super.onClose();
        this.deviceListGeneration++;
        this.stopPrivilegedTopProcesses();
        Utils.networkMonitor.unlisten(this, 'networkIO');
        Utils.networkMonitor.unlisten(this, 'detailedNetworkIO');
        Utils.networkMonitor.unlisten(this, 'publicIps');
        Utils.networkMonitor.unlisten(this, 'routes');
        Utils.networkMonitor.unlisten(this, 'wireless');
        Utils.networkMonitor.unlisten(this, 'topProcesses');
        Utils.networkMonitor.unlisten(this, 'topProcessesStop');

        if(this.updateTimer) {
            GLib.source_remove(this.updateTimer);
            this.updateTimer = 0;
        }
        if(this.publicIpv6.refreshTimer) {
            GLib.source_remove(this.publicIpv6.refreshTimer);
            this.publicIpv6.refreshTimer = 0;
        }
        this.publicIpv6.refreshStatus = RefreshStatus.IDLE;
        this.setLoading(this.publicIPv4.value, false);
        this.setLoading(this.publicIpv6.value1, false);
        this.updateIpsFooterLabel();
    }

    private showNetworkIOLoading() {
        this.graph.setUsageHistory([]);
        this.setLoading(this.totalUploadSpeedValueLabel, true);
        this.setLoading(this.totalDownloadSpeedValueLabel, true);
    }

    private showPublicIpsLoading() {
        this.publicIPLabel.show();
        this.publicIPContainer.show();
        this.publicIPv4.label.show();
        this.publicIPv4.value.show();
        this.publicIpv6.label.show();
        this.publicIpv6.value1.show();
        this.publicIpv6.value2.hide();
        this.setLoading(this.publicIPv4.value, true);
        this.setLoading(this.publicIpv6.value1, true);
        this.updateIpsFooterLabel();
    }

    private showRoutesLoading() {
        this.defaultRouteDevice.text = '';
        this.routesPopup?.close(AnimationUtils.getMenuParams(true));
        this.updateRoutesPopup([]);
        this.setLoading(this.defaultRouteGateway, true);
    }

    update(code: string, forced: boolean = false) {
        if(!this.needsUpdate(code, forced)) return;

        if(code === 'deviceList') {
            const generation = ++this.deviceListGeneration;
            Utils.lowPriorityTask(() => {
                if(!this.isOpen || generation !== this.deviceListGeneration) return;
                this.updateDeviceList();
            }, GLib.PRIORITY_DEFAULT);
            return;
        }
        if(code === 'networkIO') {
            const usage = Utils.networkMonitor.getUsageHistory('networkIO');
            this.graph.setUsageHistory(usage);

            const current = Utils.networkMonitor.getCurrentValue('networkIO');
            if(current) {
                this.setLoading(this.totalUploadSpeedValueLabel, false);
                this.setLoading(this.totalDownloadSpeedValueLabel, false);

                const formatSpeed = (value: number) =>
                    value ? Utils.formatBytesPerSec(value, this.ioUnit, 3) : '-';
                this.totalUploadSpeedValueLabel.text = formatSpeed(current.bytesUploadedPerSec);
                this.totalDownloadSpeedValueLabel.text = formatSpeed(current.bytesDownloadedPerSec);
            } else {
                this.showNetworkIOLoading();
            }
            this.updateTotals(this.networkActivityPopup, current);
            return;
        }
        if(code === 'detailedNetworkIO') {
            const current = Utils.networkMonitor.getCurrentValue('detailedNetworkIO');

            if(current) {
                for(const [id, device] of this.devices.entries()) {
                    const data = current.get(id);
                    this.setActivity(
                        device.uploadValueLabel,
                        device.uploadActivityIcon,
                        'upload',
                        data?.bytesUploadedPerSec
                    );
                    this.setActivity(
                        device.downloadValueLabel,
                        device.downloadActivityIcon,
                        'download',
                        data?.bytesDownloadedPerSec
                    );
                    this.updateTotals(this.devicesTotalsPopup.get(id), data);
                }
            }
            return;
        }
        if(code === 'topProcessesStop') {
            this.stopPrivilegedTopProcesses();
            return;
        }
        if(code === 'topProcesses') {
            const topProcesses = Utils.networkMonitor.getCurrentValue('topProcesses');

            if(Utils.nethogsHasCapsCached() !== true) {
                this.startPrivilegedTopProcesses();
            }

            const loading =
                !topProcesses ||
                !Array.isArray(topProcesses) ||
                this.isOpenUpdatePending('topProcesses');
            for(let i = 0; i < NetworkMonitor.TOP_PROCESSES_LIMIT; i++) {
                const label = this.topProcesses.labels[i];
                const popup = this.topProcessesPopup?.processes?.get(i);

                if(loading || !topProcesses[i]?.process) {
                    if(label) {
                        this.clearTopProcess(label);
                        this.setLoading(label.label, loading);
                        if(!loading) label.label.text = '-';
                    }
                    if(popup) this.setPopupProcessVisible(popup, false);
                    continue;
                }

                const { process, upload, download } = topProcesses[i];

                if(label) {
                    this.setLoading(label.label, false);
                    label.label.text = process.exec;
                    this.setActivity(label.upload.value, label.upload.icon, 'upload', upload);
                    this.setActivity(
                        label.download.value,
                        label.download.icon,
                        'download',
                        download
                    );
                }
                if(popup) {
                    this.setPopupProcessVisible(popup, true);
                    popup.label.text = process.exec;
                    if(popup.description) popup.description.text = process.cmd;
                    this.setActivity(popup.upload.value, popup.upload.icon, 'upload', upload);
                    this.setActivity(
                        popup.download.value,
                        popup.download.icon,
                        'download',
                        download
                    );
                }
            }
            return;
        }
        if(code === 'publicIps') {
            this.setLoading(this.publicIPv4.value, false);
            this.setLoading(this.publicIpv6.value1, false);

            if(this.publicIpv6.refreshStatus === RefreshStatus.REFRESHING) {
                this.publicIpv6.refreshStatus = RefreshStatus.DONE;
                this.updateIpsFooterLabel();

                this.publicIpv6.refreshTimer = GLib.timeout_add_seconds(
                    GLib.PRIORITY_DEFAULT,
                    2,
                    () => {
                        this.publicIpv6.refreshTimer = 0;
                        this.publicIpv6.refreshStatus = RefreshStatus.IDLE;
                        this.updateIpsFooterLabel();
                        return GLib.SOURCE_REMOVE;
                    }
                );
            } else {
                this.updateIpsFooterLabel();
            }

            const publicIPv4 = Utils.networkMonitor.getCurrentValue('publicIpv4Address');
            if(publicIPv4) {
                this.publicIPv4.label.show();
                this.publicIPv4.value.show();
                this.publicIPv4.value.text = publicIPv4;
            } else {
                this.publicIPv4.label.hide();
                this.publicIPv4.value.hide();
            }

            const publicIpv6 = Utils.networkMonitor.getCurrentValue('publicIpv6Address');
            if(publicIpv6) {
                this.publicIpv6.label.show();

                if(publicIpv6.length >= 20) {
                    this.publicIpv6.value1.show();
                    this.publicIpv6.value2.show();

                    const parts = publicIpv6.split(':');
                    const mid = Math.floor(parts.length / 2);
                    const part1 = parts.slice(0, mid).join(':') + ':';
                    const part2 = parts.slice(mid).join(':');

                    this.publicIpv6.value1.text = part1;
                    this.publicIpv6.value2.text = part2;
                } else {
                    this.publicIpv6.value1.show();
                    this.publicIpv6.value2.hide();
                    this.publicIpv6.value1.text = publicIpv6;
                }
            } else {
                this.publicIpv6.label.hide();
                this.publicIpv6.value1.hide();
                this.publicIpv6.value2.hide();
            }

            if(!publicIPv4 && !publicIpv6) {
                this.publicIPLabel.hide();
                this.publicIPContainer.hide();
            } else {
                this.publicIPLabel.show();
                this.publicIPContainer.show();
            }
            return;
        }
        if(code === 'routes') {
            const routes: RouteInfo[] = Utils.networkMonitor.getCurrentValue('routes');
            this.setLoading(this.defaultRouteGateway, false);
            this.defaultRouteDevice.text = routes?.[0]?.device ?? '-';
            this.defaultRouteGateway.text = routes?.[0]?.gateway ?? '-';
            this.updateRoutesPopup(routes ?? []);
            return;
        }
        if(code === 'wireless') {
            this.updateWireless();
            return;
        }
    }

    private updateWireless() {
        const wirelessDevices: Map<string, NetworkWirelessInfo> | undefined =
            Utils.networkMonitor.getCurrentValue('wireless');

        for(const [id, device] of this.devices.entries()) {
            const popup = this.devicesWirelessPopup.get(id);
            const info = wirelessDevices?.get(id);
            if(!popup || !info?.EESSID) {
                device.wirelessButton.hide();
                continue;
            }

            device.wirelessLabel.text = info.EESSID;
            device.wirelessButton.show();
            for(const key of Object.keys(popup.rows) as WirelessKey[])
                this.setRow(popup.rows[key], info[key]);
        }
    }

    startPrivilegedTopProcesses() {
        if(Utils.nethogsHasCapsCached() === true || this.privilegedTopProcesses) {
            return;
        }

        this.privilegedTopProcesses = true;
        if(this.topProcesses.subSeparator) {
            this.topProcesses.subSeparator.hide();
        }
        this.topProcesses.hoverButton.show();
    }

    stopPrivilegedTopProcesses() {
        if(Utils.nethogsHasCapsCached() === true || !this.privilegedTopProcesses) {
            return;
        }

        this.privilegedTopProcesses = false;
        Utils.networkMonitor.stopNethogs();
        if(this.topProcesses.subSeparator) {
            this.topProcesses.subSeparator.show();
        }
        this.topProcesses.hoverButton.hide();
    }

    private get ioUnit(): any {
        return Config.get_string('network-io-unit');
    }

    /** Speed next to its arrow, which has got a color only while there is activity */
    private setActivity(
        label: St.Label,
        icon: St.Icon,
        direction: 'upload' | 'download',
        bytesPerSec?: number
    ) {
        if(!bytesPerSec || bytesPerSec <= 0) {
            label.text = '-';
            icon.style = IDLE_ARROW_STYLE;
            return;
        }

        const color =
            direction === 'upload'
                ? Config.get_string('network-menu-arrow-color1') || 'rgba(29,172,214,1.0)'
                : Config.get_string('network-menu-arrow-color2') || 'rgba(214,29,29,1.0)';
        label.text = Utils.formatBytesPerSec(bytesPerSec, this.ioUnit, 3);
        icon.style = `color:${color};`;
    }

    private setPopupProcessVisible(process: TopProcess, visible: boolean) {
        process.label.visible = visible;
        if(process.description) process.description.visible = visible;
        process.upload.container.visible = visible;
        process.download.container.visible = visible;
    }

    /** Clear elements before updating them (in case of a lagging update) */
    private clearDevices() {
        for(const device of this.devices.values()) {
            device.uploadValueLabel.text = '';
            device.uploadActivityIcon.style = IDLE_ARROW_STYLE;
            device.downloadValueLabel.text = '';
            device.downloadActivityIcon.style = IDLE_ARROW_STYLE;
        }
        for(const popup of this.devicesTotalsPopup.values()) this.updateTotals(popup);
    }

    private clearTopProcess(process: TopProcess) {
        process.label.text = '';
        process.upload.value.text = '';
        process.upload.icon.style = IDLE_ARROW_STYLE;
        process.download.value.text = '';
        process.download.icon.style = IDLE_ARROW_STYLE;
    }

    private clearTopProcesses() {
        for(const process of this.topProcesses.labels) {
            this.clearTopProcess(process);
            this.setLoading(process.label, true);
        }
        for(const process of this.topProcessesPopup?.processes?.values() ?? [])
            this.setPopupProcessVisible(process, false);
    }

    override destroy() {
        this.deviceListGeneration++;
        this.close(AnimationUtils.getMenuParams(false));
        this.onClose();

        this.stopPrivilegedTopProcesses();
        Utils.networkMonitor.unlisten(this, 'topProcessesStop');

        Config.clear(this);
        Signal.clear(this.publicIPContainer);

        this.graph?.destroy();
        this.graph = undefined as any;

        if(this.publicIpv6.refreshTimer) {
            GLib.source_remove(this.publicIpv6.refreshTimer);
            this.publicIpv6.refreshTimer = 0;
        }

        this.networkActivityPopup?.destroy();
        this.networkActivityPopup = undefined as any;

        this.topProcessesPopup?.destroy();
        this.topProcessesPopup = undefined as any;
        this.topProcesses = undefined as any;

        this.routesPopup?.destroy();
        this.routesPopup = undefined as any;

        if(this.devicesInfoPopup) {
            for(const popup of this.devicesInfoPopup.values()) {
                popup.destroy();
            }
            this.devicesInfoPopup = undefined as any;
        }
        if(this.devicesWirelessPopup) {
            for(const popup of this.devicesWirelessPopup.values()) {
                popup.destroy();
            }
            this.devicesWirelessPopup = undefined as any;
        }
        if(this.devicesTotalsPopup) {
            for(const popup of this.devicesTotalsPopup.values()) {
                popup.destroy();
            }
            this.devicesTotalsPopup = undefined as any;
        }
        if(this.devicesAddressesPopup) {
            for(const popup of this.devicesAddressesPopup.values()) {
                popup.destroy();
            }
            this.devicesAddressesPopup = undefined as any;
        }

        super.destroy();
    }
}
