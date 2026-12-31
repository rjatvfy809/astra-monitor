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

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {
    ExtensionPreferences,
    gettext as _,
} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import Utils from './src/utils/utils.js';
import Config from './src/config.js';

import PrefsUtils from './src/prefs/prefsUtils.js';
import Welcome from './src/prefs/welcome.js';
import Profiles from './src/prefs/profiles.js';
import Visualization from './src/prefs/visualization.js';
import Processors from './src/prefs/processors.js';
import Gpu from './src/prefs/gpu.js';
import Npu from './src/prefs/npu.js';
import Memory from './src/prefs/memory.js';
import Storage from './src/prefs/storage.js';
import Network from './src/prefs/network.js';
import Sensors from './src/prefs/sensors.js';
import Utility from './src/prefs/utility.js';
import About from './src/prefs/about.js';

import Signal from './src/signal.js';

export default class AstraMonitorPrefs extends ExtensionPreferences {
    private minimumSize = { width: 600, height: 300 };
    private defaultSize = { width: 850, height: 700 };

    private active: Adw.ActionRow | null = null;

    private welcome!: Welcome;
    private profiles!: Profiles;
    private visualization!: Visualization;
    private processors!: Processors;
    private gpu!: Gpu;
    private npu!: Npu;
    private memory!: Memory;
    private storage!: Storage;
    private network!: Network;
    private sensors!: Sensors;
    private utility!: Utility;
    private about!: About;

    private loadCustomTheme() {
        try {
            const display = Gdk.Display.get_default();
            if(!display) throw new Error('Display not found');
            const iconTheme = Gtk.IconTheme.get_for_display(display);
            if(!Utils.metadata) throw new Error('Metadata not found');
            const iconsPath = (Utils.metadata as any).dir.get_child('icons').get_path();
            if(!iconsPath) throw new Error('Icons path not found');
            iconTheme.add_search_path(iconsPath);
        } catch(e: any) {
            Utils.error('Error loading custom theme', e);
        }
    }

    async fillPreferencesWindow(window: Adw.PreferencesWindow) {
        try {
            Utils.init({
                service: 'prefs',
                metadata: this.metadata,
                settings: this.getSettings(),
            });
            PrefsUtils.expanded = new Map();

            Signal.connect(window, 'close-request', () => {
                PrefsUtils.flushInputs();
                Utils.clear();

                this.active = null;
                this.welcome = undefined as any;
                this.profiles = undefined as any;
                this.visualization = undefined as any;
                this.processors = undefined as any;
                this.gpu = undefined as any;
                this.npu = undefined as any;
                this.memory = undefined as any;
                this.storage = undefined as any;
                this.network = undefined as any;
                this.sensors = undefined as any;
                this.utility = undefined as any;
                this.about = undefined as any;
                PrefsUtils.expanded = undefined as any;
            });

            this.loadCustomTheme();

            //! Add dummy page to avoid exception
            window.add(new Adw.PreferencesPage());

            const navigation = new Adw.NavigationSplitView({
                vexpand: true,
                hexpand: true,
            });

            //! Set content in idle loop to bypass the check and avoid immediate crashes
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                window.set_content(navigation);
                return GLib.SOURCE_REMOVE;
            });

            this.welcome = new Welcome(this);
            this.profiles = new Profiles(this);
            this.visualization = new Visualization(this);
            this.processors = new Processors(this);
            this.gpu = new Gpu(this);
            this.npu = new Npu(this);
            this.memory = new Memory(this);
            this.storage = new Storage(this);
            this.network = new Network(this);
            this.sensors = new Sensors(this);
            this.utility = new Utility(this, window);
            this.about = new About(this);

            const settings = new Gio.Settings({ schema: 'org.gnome.desktop.interface' });
            const colorScheme = settings.get_string('color-scheme');

            if(
                colorScheme === 'prefer-dark' ||
                (Gtk.Settings.get_default()?.gtkApplicationPreferDarkTheme ?? false) ||
                Adw.StyleManager.get_default().dark
            ) {
                AstraMonitorPrefs.addCss(`
                    .am-active {
                        background-color: rgba(255, 255, 255, 0.1);
                    }
                `);
            } else {
                AstraMonitorPrefs.addCss(`
                    .am-active {
                        background-color: rgba(0, 0, 0, 0.1);
                    }
                `);
            }
            this.setupSidebar(navigation);

            Config.connect(this, 'changed', (_settings: Gio.Settings, key: string) => {
                try {
                    if(Config.globalSettingsKeys.includes(key)) {
                        return;
                    }
                    Config.updatedProfilesConfig(key);
                } catch(e: any) {
                    Utils.error('Error updating profile config', e);
                }
            });
        } catch(e: any) {
            Utils.error('Error filling preferences window', e);
        }

        window.set_default_size(this.defaultSize.width, this.defaultSize.height);
        window.set_size_request(this.minimumSize.width, this.minimumSize.height);
    }

    private setupSidebar(navigation: Adw.NavigationSplitView) {
        const sidebar = new Adw.NavigationPage({
            title: 'Astra Monitor',
        });

        const toolbar = new Adw.ToolbarView();
        const header = new Adw.HeaderBar();
        toolbar.add_top_bar(header);
        sidebar.set_child(toolbar);

        const menu = new Adw.PreferencesPage({
            vexpand: true,
            hexpand: true,
            marginTop: 0,
            marginBottom: 0,
            marginStart: 0,
            marginEnd: 0,
        });

        const welcomeGroup = new Adw.PreferencesGroup({
            hexpand: true,
            marginTop: 0,
            marginBottom: 0,
            marginStart: 10,
            marginEnd: 10,
        });
        menu.add(welcomeGroup);

        const addPageButton = (
            props: Parameters<typeof PrefsUtils.addButtonRow>[0],
            group: Parameters<typeof PrefsUtils.addButtonRow>[1],
            getPage: () => Adw.NavigationPage
        ) =>
            PrefsUtils.addButtonRow(props, group, btn => {
                const page = getPage();
                if(navigation.content !== page) navigation.set_content(page);
                this.activateItem(btn);
            });

        const welcomeBtn = addPageButton(
            {
                title: '<b>' + _('Overview') + '</b>',
                iconName: 'am-home-symbolic',
                useMarkup: true,
            },
            welcomeGroup,
            () => this.welcome.page
        );

        const generalGroup = new Adw.PreferencesGroup({
            hexpand: true,
            marginTop: 0,
            marginBottom: 0,
            marginStart: 10,
            marginEnd: 10,
        });
        menu.add(generalGroup);

        const profilesBtn = addPageButton(
            { title: _('Profiles'), iconName: 'am-profile-symbolic' },
            generalGroup,
            () => this.profiles.page
        );

        const updateProfileName = () => {
            const currentProfile = Config.get_string('current-profile') ?? 'default';
            profilesBtn.subtitle = '  ' + currentProfile;
        };
        updateProfileName();
        Config.connect(profilesBtn, 'changed::current-profile', updateProfileName);

        addPageButton(
            { title: _('Visualization'), iconName: 'am-ui-symbolic' },
            generalGroup,
            () => this.visualization.page
        );

        const monitorsGroup = new Adw.PreferencesGroup({
            hexpand: true,
            marginTop: 0,
            marginBottom: 0,
            marginStart: 10,
            marginEnd: 10,
        });
        menu.add(monitorsGroup);

        // Expandable section: opening it also opens its first page
        const addMonitor = (
            title: string,
            iconName: string,
            pages: [title: string, getPage: () => Adw.NavigationPage][]
        ) => {
            let defaultBtn: Adw.ActionRow | null = null;
            const section = PrefsUtils.addExpanderRow(
                { title, iconName },
                monitorsGroup,
                'menu',
                expanded => {
                    if(!expanded || !defaultBtn) return;
                    defaultBtn.activate();
                    if(defaultBtn.get_mapped()) defaultBtn.grab_focus();
                }
            );
            for(const [pageTitle, getPage] of pages) {
                const button = addPageButton({ title: pageTitle, tabs: 1 }, section, getPage);
                defaultBtn ??= button;
            }
            return section;
        };

        const processors = addMonitor(_('Processors'), 'am-cpu-symbolic', [
            [_('General'), () => this.processors.generalPage],
            [_('Header'), () => this.processors.headerPage],
            [_('Menu'), () => this.processors.menuPage],
        ]);
        const gpu = addMonitor(_('GPU'), 'am-gpu-symbolic', [
            [_('General'), () => this.gpu.generalPage],
            [_('Header'), () => this.gpu.headerPage],
        ]);
        const npu = addMonitor(_('NPU'), 'am-npu-symbolic', [
            [_('General'), () => this.npu.generalPage],
            [_('Header'), () => this.npu.headerPage],
        ]);
        const memory = addMonitor(_('Memory'), 'am-memory-symbolic', [
            [_('General'), () => this.memory.generalPage],
            [_('Header'), () => this.memory.headerPage],
            [_('Menu'), () => this.memory.menuPage],
        ]);
        const storage = addMonitor(_('Storage'), 'am-harddisk-symbolic', [
            [_('General'), () => this.storage.generalPage],
            [_('Header'), () => this.storage.headerPage],
            [_('Menu'), () => this.storage.menuPage],
        ]);
        const network = addMonitor(_('Network'), 'am-network-symbolic', [
            [_('General'), () => this.network.generalPage],
            [_('Header'), () => this.network.headerPage],
            [_('Menu'), () => this.network.menuPage],
        ]);
        const sensors = addMonitor(_('Sensors'), 'am-temperature-symbolic', [
            [_('General'), () => this.sensors.generalPage],
            [_('Header'), () => this.sensors.headerPage],
        ]);

        const aboutGroup = new Adw.PreferencesGroup({
            hexpand: true,
            marginTop: 0,
            marginBottom: 0,
            marginStart: 10,
            marginEnd: 10,
        });
        menu.add(aboutGroup);

        addPageButton(
            { title: _('Utility'), iconName: 'am-tools-symbolic' },
            aboutGroup,
            () => this.utility.page
        );
        addPageButton(
            { title: _('About'), iconName: 'am-dialog-info-symbolic' },
            aboutGroup,
            () => this.about.page
        );

        toolbar.set_content(menu);

        const categories: { [category: string]: Adw.ActionRow | Adw.ExpanderRow } = {
            processors,
            gpu,
            npu,
            memory,
            storage,
            network,
            sensors,
            profiles: profilesBtn,
        };
        const defaultCategory = Config.get_string('queued-pref-category') ?? '';
        if(defaultCategory) Config.set('queued-pref-category', '', 'string');
        (categories[defaultCategory] ?? welcomeBtn).activate();

        navigation.set_sidebar(sidebar);
    }

    private activateItem(item: Adw.ActionRow) {
        this.active?.remove_css_class('am-active');
        item.add_css_class('am-active');
        this.active = item;
    }

    private static addCss(cssData: string) {
        const display = Gdk.Display.get_default();
        if(display) {
            const cssProvider = new Gtk.CssProvider();
            cssProvider.load_from_data(cssData, cssData.length);

            Gtk.StyleContext.add_provider_for_display(
                display,
                cssProvider,
                Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
            );
        }
    }
}
