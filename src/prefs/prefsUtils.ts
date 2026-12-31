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
import GLib from 'gi://GLib';
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';

import { gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import Config, { TypeEnumStr } from '../config.js';
import Utils from '../utils/utils.js';

type RowProps = {
    title: string;
    subtitle?: string;
    iconName?: string;
    tabs?: number;
    useMarkup?: boolean;
};

type AdjustamentProps = {
    min: number;
    max: number;
    digits?: number;
    step?: number;
    page?: number;
};

type RowContainer = Adw.PreferencesGroup | Adw.ExpanderRow;

type SwitchCallback = {
    watch: string;
    get: () => boolean;
    set: (value: boolean) => void;
};
type ColorCallback = (color: string) => void;

export type Choice = { value: any; text: string; disabled?: boolean };

export default class PrefsUtils {
    public static expanded: Map<string, any>;

    /** Text inputs edited but not saved yet */
    private static pendingInputs: Map<Gtk.Entry, () => void> = new Map();

    /** Saves the edited text inputs without waiting for their delay */
    public static flushInputs() {
        for(const commit of [...PrefsUtils.pendingInputs.values()]) commit();
    }

    public static addExpanderRow(
        props: RowProps,
        group: RowContainer,
        groupTag: string,
        callback?: (expanded: boolean) => void
    ) {
        const { tabs, iconName, ...rowProps } = props;
        const section = new Adw.ExpanderRow({ ...rowProps, useMarkup: true });
        PrefsUtils.addRow(section, group, tabs, iconName);

        section.connect('notify::expanded', widget => {
            if(callback) callback(widget.expanded);

            const expanderRow = PrefsUtils.expanded.get(groupTag);
            if(widget.expanded) {
                if(expanderRow && expanderRow !== widget) {
                    expanderRow.expanded = false;
                }
                PrefsUtils.expanded.set(groupTag, widget);
            } else if(expanderRow === widget) {
                PrefsUtils.expanded.delete(groupTag);
            }
        });
        return section;
    }

    public static addLabelRow(props: RowProps, label: string, group: RowContainer) {
        const row = PrefsUtils.createRow(props, group);
        row.add_suffix(new Gtk.Label({ label }));
    }

    public static addTextInputRow(
        props: RowProps,
        setting: string,
        group: RowContainer,
        reset?: string
    ) {
        const row = PrefsUtils.createRow(props, group);

        const entry = new Gtk.Entry({
            text: Config.get_string(setting) || '',
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
        });

        let timeoutId: GLib.Source | undefined;
        const cancel = () => {
            if(timeoutId) clearTimeout(timeoutId);
            timeoutId = undefined;
            PrefsUtils.pendingInputs.delete(entry);
        };
        const commit = () => {
            if(!timeoutId) return;
            cancel();
            const text = entry.get_text();
            if(text !== Config.get_string(setting)) Config.set(setting, text, 'string');
        };

        entry.connect('changed', () => {
            cancel();
            timeoutId = setTimeout(commit, 1000);
            PrefsUtils.pendingInputs.set(entry, commit);
        });

        Config.connect(entry, 'changed::' + setting, () => {
            const text = Config.get_string(setting) || '';
            if(entry.get_text() !== text) entry.set_text(text);
            cancel();
        });

        if(reset !== undefined) {
            PrefsUtils.addResetButton(row, () => {
                entry.set_text(reset);
                commit();
            });
        }

        row.add_suffix(entry);
        row.activatableWidget = entry;
    }

    public static addButtonRow(
        props: RowProps,
        group: RowContainer,
        callback?: (...args: any[]) => void
    ) {
        const row = PrefsUtils.createRow(props, group);
        row.activatable = true;
        if(callback) row.connect('activated', callback);
        return row;
    }

    public static addLinkRow(props: RowProps, url: string, group: RowContainer) {
        const row = PrefsUtils.createRow(
            { ...props, title: `🔗 ${props.title}`, useMarkup: true },
            group
        );

        const linkBtn = new Gtk.LinkButton({
            label: '',
            uri: url,
            halign: Gtk.Align.END,
            widthRequest: 1,
            opacity: 0,
        });
        row.add_suffix(linkBtn);
        row.activatableWidget = linkBtn;
    }

    public static addStatusLabel(props: RowProps, iconName: string, group: RowContainer) {
        const row = PrefsUtils.createRow(props, group);
        const icon = new Gtk.Image({ iconName, pixelSize: 16, marginEnd: 10 });
        row.add_prefix(icon);
        return { row, icon };
    }

    public static addSwitchRow(
        props: RowProps,
        setting: string | SwitchCallback,
        group: RowContainer
    ) {
        const row = PrefsUtils.createRow(props, group);

        const isCallback = typeof setting !== 'string';
        const toggle = new Gtk.Switch({
            active: isCallback ? setting.get() : Config.get_boolean(setting),
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
        });
        if(!isCallback) {
            Config.bind(setting, toggle, 'active', Gio.SettingsBindFlags.DEFAULT);
        } else {
            toggle.connect('state-set', (_widget, state) => {
                setting.set(state);
                return false;
            });
            Config.connect(toggle, 'changed::' + setting.watch, () => {
                toggle.active = setting.get();
            });
        }

        row.add_suffix(toggle);
        row.activatableWidget = toggle;
    }

    public static addColorRow(
        props: RowProps,
        setting: string | ColorCallback,
        group: RowContainer,
        reset?: string
    ) {
        const row = PrefsUtils.createRow(props, group);
        const isCallback = typeof setting === 'function';

        const button = new Gtk.ColorButton({ useAlpha: true });
        const showColor = (color?: string | null) => {
            const rgba = new Gdk.RGBA();
            rgba.parse(color || 'rgba(0,0,0,0)');
            button.set_rgba(rgba);
        };
        const save = (color: string) => {
            if(isCallback) setting(color);
            else Config.set(setting, color, 'string');
        };

        showColor(isCallback ? undefined : Config.get_string(setting));
        button.connect('color-set', widget => save(widget.get_rgba().to_string() || ''));

        if(!isCallback) {
            Config.connect(button, 'changed::' + setting, () => {
                showColor(Config.get_string(setting));
            });
        }

        if(reset !== undefined) {
            PrefsUtils.addResetButton(row, () => {
                save(reset);
                showColor(reset);
            });
        }

        row.add_suffix(button);
        row.activatableWidget = button;
    }

    public static addDropRow(
        props: RowProps,
        values: () => Promise<Choice[]>,
        setting: string,
        group: RowContainer,
        type: TypeEnumStr = 'int',
        reset?: string
    ) {
        const row = PrefsUtils.createRow(props, group);
        row.add_suffix(new Gtk.Box({ widthRequest: 10 }));

        const createFactory = (labelProps: Partial<Gtk.Label.ConstructorProps>) => {
            const factory = new Gtk.SignalListItemFactory();
            factory.connect('setup', (_factory, item) => {
                (item as any).set_child(new Gtk.Label({ halign: Gtk.Align.START, ...labelProps }));
            });
            factory.connect('bind', (_factory, item) => {
                (item as any).get_child().set_label((item as any).get_item().get_string());
            });
            return factory;
        };

        const select = new Gtk.DropDown({
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            hexpand: false,
            vexpand: false,
            factory: createFactory({ ellipsize: Pango.EllipsizeMode.END, maxWidthChars: 80 }),
            listFactory: createFactory({}),
        });

        let choices: Choice[] = [];
        let updating = false;

        const showSelected = () => {
            const index = PrefsUtils.findChoice(
                choices,
                PrefsUtils.getSavedValue(setting, type),
                type
            );
            // Nothing is selected when the saved value isn't available anymore
            const position = index === -1 ? Gtk.INVALID_LIST_POSITION : index;
            if(select.selected !== position) select.selected = position;

            const text = choices[index]?.text ?? '';
            select.set_tooltip_text(text);
            row.set_tooltip_text(text);
        };

        select.connect('notify::selected', () => {
            const choice = choices[select.selected];
            if(!updating && choice) PrefsUtils.saveChoice(setting, choice, type);
        });

        const update = () => {
            values()
                .then(newChoices => {
                    updating = true;
                    choices = newChoices;
                    select.set_model(Gtk.StringList.new(choices.map(choice => choice.text)));
                    showSelected();
                })
                .catch((e: any) => {
                    Utils.error(`Error loading choices of ${setting}`, e);
                })
                .finally(() => {
                    updating = false;
                });
        };
        update();
        Config.connect(select, 'changed::' + setting, update);

        if(reset !== undefined) {
            PrefsUtils.addResetButton(row, () => {
                const choice = choices[PrefsUtils.findChoice(choices, reset, type)];
                if(choice) PrefsUtils.saveChoice(setting, choice, type);
            });
        }

        row.add_suffix(select);
        row.activatableWidget = select;
        return { update };
    }

    public static addComboRow(
        props: RowProps,
        choices: Choice[],
        setting: string,
        group: RowContainer,
        type: TypeEnumStr = 'int',
        reset?: string
    ) {
        const row = PrefsUtils.createRow(props, group);

        const store = new Gtk.ListStore();
        store.set_column_types([GObject.TYPE_STRING, GObject.TYPE_BOOLEAN]);
        for(const choice of choices)
            store.set(store.append(), [0, 1], [choice.text, choice.disabled !== true]);

        const select = new Gtk.ComboBox({
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            hexpand: false,
            vexpand: false,
            model: store,
        });

        const renderer = new Gtk.CellRendererText();
        select.pack_start(renderer, true);
        select.add_attribute(renderer, 'text', 0);
        select.add_attribute(renderer, 'sensitive', 1);

        const showSelected = () => {
            const index = PrefsUtils.findChoice(
                choices,
                PrefsUtils.getSavedValue(setting, type),
                type
            );
            if(select.get_active() !== index) select.set_active(index);

            const text = choices[index]?.text ?? '';
            select.set_tooltip_text(text);
            row.set_tooltip_text(text);
        };
        showSelected();

        select.connect('notify::active', () => {
            const choice = choices[select.get_active()];
            if(choice) PrefsUtils.saveChoice(setting, choice, type);
        });
        Config.connect(select, 'changed::' + setting, showSelected);

        if(reset !== undefined) {
            PrefsUtils.addResetButton(row, () => {
                const choice = choices[PrefsUtils.findChoice(choices, reset, type)];
                if(choice) PrefsUtils.saveChoice(setting, choice, type);
            });
        }

        row.add_suffix(select);
    }

    public static addSpinRow(
        props: RowProps,
        setting: string,
        group: RowContainer,
        adj: AdjustamentProps,
        numeric: boolean = true,
        reset?: number
    ) {
        const row = PrefsUtils.createRow(props, group);

        const digits = adj.digits ?? 0;
        const type = digits === 0 ? 'int' : 'number';
        const getValue = () =>
            digits === 0 ? Config.get_int(setting) : Config.get_double(setting);

        const spinButton = new Gtk.SpinButton({
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            hexpand: false,
            vexpand: false,
            xalign: 0.5,
            adjustment: new Gtk.Adjustment({
                lower: adj.min,
                upper: adj.max,
                stepIncrement: adj.step ?? 1,
                pageIncrement: adj.page ?? 10,
                value: getValue(),
            }),
            digits,
            numeric,
        });

        spinButton.connect('notify::value', widget => {
            if(widget.value !== getValue()) Config.set(setting, widget.value, type);
        });
        Config.connect(spinButton, 'changed::' + setting, () => {
            const value = getValue();
            if(spinButton.value !== value) spinButton.value = value;
        });

        if(reset !== undefined) {
            PrefsUtils.addResetButton(row, () => {
                spinButton.value = reset;
            });
        }

        row.add_suffix(spinButton);
        row.activatableWidget = spinButton;
    }

    public static addFontRow(
        props: RowProps,
        setting: string,
        group: RowContainer,
        reset?: string
    ) {
        if(!Utils.metadata) throw new Error('Metadata not found');

        const row = PrefsUtils.createRow(props, group);

        const fontButton = new Gtk.FontButton({
            modal: true,
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            hexpand: false,
            vexpand: false,
            useSize: false,
            level: Gtk.FontChooserLevel.FAMILY,
            previewText: 'Astra Monitor v' + Utils.metadata.version,
            font: Config.get_string(setting) || '',
        });

        fontButton.connect('font-set', widget => {
            Config.set(setting, widget.fontDesc.get_family(), 'string');
        });
        Config.connect(fontButton, 'changed::' + setting, () => {
            fontButton.font = Config.get_string(setting) || '';
        });

        if(reset !== undefined) {
            PrefsUtils.addResetButton(row, () => {
                Config.set(setting, reset, 'string');
            });
        }

        row.add_suffix(fontButton);
        row.activatableWidget = fontButton;
    }

    public static addOrderingRows(config: string, group: RowContainer, tabs: number = 0) {
        const count = Config.get_json(config).length;
        for(let index = 0; index < count; index++) {
            PrefsUtils.addOrderingItem(index, count, config, group, tabs + 1);
        }
    }

    private static addOrderingItem(
        index: number,
        count: number,
        config: string,
        group: RowContainer,
        tabs: number
    ) {
        const row = PrefsUtils.createRow({ title: '', tabs }, group);

        const addMoveButton = (offset: number, iconName: string, tooltipText: string) => {
            const button = new Gtk.Button({
                child: new Gtk.Image({ iconName, pixelSize: 16 }),
                marginStart: offset > 0 ? 10 : 0,
                marginTop: 10,
                marginBottom: 10,
            });
            row.add_suffix(button);

            if(index + offset < 0 || index + offset >= count) {
                button.sensitive = false;
                button.opacity = 0;
                return;
            }

            button.tooltipText = tooltipText;
            button.connect('clicked', () => {
                const list = Config.get_json(config);
                const [removed] = list.splice(index, 1);
                list.splice(index + offset, 0, removed);
                Config.set(config, list, 'json');
            });
        };
        addMoveButton(-1, 'go-up-symbolic', _('Move up'));
        addMoveButton(1, 'go-down-symbolic', _('Move down'));

        const updateTitle = () => {
            const item = Config.get_json(config)?.[index] || '';
            row.title = `${index + 1}. ${Utils.capitalize(item, false)}`;
        };
        updateTitle();
        Config.connect(row, 'changed::' + config, updateTitle);
    }

    private static createRow(props: RowProps, group: RowContainer): Adw.ActionRow {
        const { tabs, iconName, ...rowProps } = props;
        const row = new Adw.ActionRow(rowProps);
        PrefsUtils.addRow(row, group, tabs, iconName);
        return row;
    }

    private static addRow(
        row: Adw.ActionRow | Adw.ExpanderRow,
        group: RowContainer,
        tabs?: number,
        iconName?: string
    ) {
        if(tabs) row.add_prefix(new Gtk.Box({ marginStart: tabs * 20 }));
        if(iconName) row.add_prefix(new Gtk.Image({ iconName, pixelSize: 16, marginEnd: 4 }));

        if(group instanceof Adw.PreferencesGroup) group.add(row);
        else group.add_row(row);
    }

    private static addResetButton(row: Adw.ActionRow, callback: () => void) {
        const button = new Gtk.Button({
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            hexpand: false,
            vexpand: false,
            iconName: 'edit-undo-symbolic',
        });
        button.connect('clicked', callback);
        row.add_suffix(button);
    }

    private static getSavedValue(setting: string, type: TypeEnumStr): any {
        switch(type) {
            case 'boolean':
                return Config.get_boolean(setting);
            case 'string':
            case 'json':
                return Config.get_string(setting);
            case 'int':
                return Config.get_int(setting);
            case 'number':
                return Config.get_double(setting);
            default:
                return Config.get_value(setting);
        }
    }

    /** @param value JSON choices are looked up by their JSON string */
    private static findChoice(choices: Choice[], value: any, type: TypeEnumStr): number {
        return choices.findIndex(
            choice => (type === 'json' ? JSON.stringify(choice.value) : choice.value) === value
        );
    }

    private static saveChoice(setting: string, choice: Choice, type: TypeEnumStr) {
        const isSaved =
            PrefsUtils.findChoice([choice], PrefsUtils.getSavedValue(setting, type), type) === 0;
        if(!isSaved) Config.set(setting, choice.value, type);
    }
}
