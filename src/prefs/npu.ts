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

import Adw from 'gi://Adw';

import { gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import PrefsUtils from './prefsUtils.js';
import Utils from '../utils/utils.js';

type AstraMonitorPrefs = import('../../prefs.js').default;

export default class Npu {
    private general!: Adw.NavigationPage;
    private header!: Adw.NavigationPage;

    constructor(prefs: AstraMonitorPrefs) {
        this.setupGeneral(prefs);
        this.setupHeader(prefs);
    }

    public get generalPage() {
        return this.general;
    }

    public get headerPage() {
        return this.header;
    }

    private setupGeneral(_prefs: AstraMonitorPrefs) {
        this.general = new Adw.NavigationPage({
            title: _('NPU'),
            tag: 'general',
        });
        const toolbar = new Adw.ToolbarView();
        const header = new Adw.HeaderBar();
        header.showTitle = true;
        toolbar.add_top_bar(header);

        const generalPage = this.getGeneralPage();
        toolbar.set_content(generalPage);
        this.generalPage.set_child(toolbar);
    }

    private setupHeader(_prefs: AstraMonitorPrefs) {
        this.header = new Adw.NavigationPage({
            title: _('NPU'),
            tag: 'header',
        });
        const toolbar = new Adw.ToolbarView();
        const header = new Adw.HeaderBar();
        header.showTitle = true;
        toolbar.add_top_bar(header);

        const headerPage = this.getHeaderPage();
        toolbar.set_content(headerPage);
        this.headerPage.set_child(toolbar);
    }

    private getGeneralPage() {
        const generalPage = new Adw.PreferencesPage({
            title: _('General'),
        });

        const group = new Adw.PreferencesGroup({ title: _('General') });
        PrefsUtils.addSwitchRow(
            {
                title: _('Show'),
                subtitle: _(
                    'Supports AMD Ryzen AI NPUs (amdgpu driver) and Intel NPUs (intel_vpu driver).'
                ),
            },
            'npu-header-show',
            group
        );
        PrefsUtils.addSpinRow(
            { title: _('Update frequency (seconds)') },
            'npu-update',
            group,
            { min: 0.1, max: 10, digits: 1, step: 0.1, page: 1 },
            true,
            2
        );

        generalPage.add(group);
        return generalPage;
    }

    private getHeaderPage() {
        const headerPage = new Adw.PreferencesPage({
            title: _('Header'),
        });

        let group = new Adw.PreferencesGroup({ title: _('Header') });

        const orderSection = PrefsUtils.addExpanderRow(
            { title: _('Indicators Order') },
            group,
            'npu'
        );

        Utils.getIndicatorsOrder('npu');
        PrefsUtils.addOrderingRows('npu-indicators-order', orderSection);

        const iconSection = PrefsUtils.addExpanderRow({ title: _('Icon') }, group, 'npu');
        PrefsUtils.addSwitchRow({ title: _('Show Icon'), tabs: 1 }, 'npu-header-icon', iconSection);
        PrefsUtils.addTextInputRow(
            {
                title: _('Icon Name'),
                subtitle:
                    _('Specify a custom symbolic icon name (e.g.: "am-npu-symbolic").') +
                    '\n' +
                    _('Leave empty to use the default icon.'),
                tabs: 1,
            },
            'npu-header-icon-custom',
            iconSection,
            ''
        );
        PrefsUtils.addColorRow(
            { title: _('Icon Color'), tabs: 1 },
            'npu-header-icon-color',
            iconSection,
            ''
        );
        PrefsUtils.addColorRow(
            { title: _('Icon Alert Color'), tabs: 1 },
            'npu-header-icon-alert-color',
            iconSection,
            'rgba(235, 64, 52, 1)'
        );
        PrefsUtils.addSpinRow(
            {
                title: _('Icon Size'),
                subtitle: _('Experimental feature: may require to disable/enable the extension.'),
                iconName: 'am-dialog-warning-symbolic',
                tabs: 1,
            },
            'npu-header-icon-size',
            iconSection,
            { min: 8, max: 30, digits: 0, step: 1, page: 1 },
            true,
            18
        );

        const percentageSection = PrefsUtils.addExpanderRow(
            { title: _('Percentage') },
            group,
            'npu'
        );
        PrefsUtils.addSwitchRow(
            { title: _('Show Percentage'), tabs: 1 },
            'npu-header-percentage',
            percentageSection
        );
        PrefsUtils.addSpinRow(
            {
                title: _('Icon Alert'),
                subtitle: _('Set 0 to disable. Value is percentage of total NPU usage.'),
                tabs: 1,
            },
            'npu-header-percentage-icon-alert-threshold',
            percentageSection,
            { min: 0, max: 100, digits: 0, step: 1, page: 10 },
            true,
            0
        );

        const graphSection = PrefsUtils.addExpanderRow({ title: _('History Graph') }, group, 'npu');
        PrefsUtils.addSwitchRow(
            { title: _('Show History Graph'), tabs: 1 },
            'npu-header-graph',
            graphSection
        );
        PrefsUtils.addColorRow(
            { title: _('Main Color'), tabs: 1 },
            'npu-header-graph-color1',
            graphSection,
            'rgba(29,172,214,1.0)'
        );
        PrefsUtils.addSpinRow(
            { title: _('History Graph Width'), tabs: 1 },
            'npu-header-graph-width',
            graphSection,
            { min: 10, max: 500, digits: 0, step: 1, page: 10 },
            true,
            30
        );

        const barsSection = PrefsUtils.addExpanderRow({ title: _('Realtime Bar') }, group, 'npu');
        PrefsUtils.addSwitchRow(
            { title: _('Show Realtime Bar'), tabs: 1 },
            'npu-header-bars',
            barsSection
        );
        PrefsUtils.addColorRow(
            { title: _('Main Color'), tabs: 1 },
            'npu-header-bars-color1',
            barsSection,
            'rgba(29,172,214,1.0)'
        );

        headerPage.add(group);

        /* Tooltip */
        group = new Adw.PreferencesGroup({ title: _('Tooltip') });
        PrefsUtils.addSwitchRow({ title: _('Show Tooltip'), tabs: 0 }, 'npu-header-tooltip', group);
        headerPage.add(group);

        return headerPage;
    }
}
