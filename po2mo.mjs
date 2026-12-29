// Compiles a gettext .po file into the binary .mo format, so that install.sh
// doesn't need msgfmt. Usage: node po2mo.mjs input.po output.mo
// The output matches 'msgfmt --no-hash'.

import { readFileSync, writeFileSync } from 'node:fs';

const ESCAPES = {
    n: '\n',
    t: '\t',
    r: '\r',
    a: '\x07',
    b: '\b',
    f: '\f',
    v: '\v',
    '"': '"',
    '\\': '\\',
};

function unescape(text) {
    return text.replace(/\\(.)/g, (_, char) => {
        // octal and hex escapes are not used by translation tools
        if(!(char in ESCAPES)) throw new Error(`unsupported escape \\${char}`);
        return ESCAPES[char];
    });
}

// Returns a map of .mo keys to translations, without untranslated and fuzzy messages
function parsePo(content) {
    const messages = new Map();
    let entry = { msgstr: [] };
    let field = null;

    const finish = () => {
        const { msgctxt, msgid, plural, msgstr, fuzzy } = entry;
        entry = { msgstr: [] };
        field = null;

        // the header (empty msgid) is kept even when marked as fuzzy
        if(msgid === undefined || !msgstr[0] || (fuzzy && msgid !== '')) return;

        let key = msgctxt === undefined ? msgid : `${msgctxt}\x04${msgid}`;
        if(plural !== undefined) key += `\0${plural}`;
        let value = msgstr.join('\0');
        // left out of the header like msgfmt does, to keep the output reproducible
        if(key === '') value = value.replace(/^POT-Creation-Date:.*\n/m, '');
        messages.set(key, value);
    };

    content.split('\n').forEach((raw, index) => {
        const line = raw.trim();
        if(line === '') return;

        const match = /^(?:(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d+)\])?)\s*)?"(.*)"$/.exec(
            line
        );
        const startsEntry = line.startsWith('#') || /^msg(ctxt|id)\s*"/.test(line);
        if(startsEntry && entry.msgstr.length > 0) finish();

        if(line.startsWith('#')) {
            if(line.startsWith('#,') && /\bfuzzy\b/.test(line)) entry.fuzzy = true;
            return;
        }
        if(!match) throw new Error(`line ${index + 1}: cannot parse '${line}'`);

        const [, keyword, form, body] = match;
        if(keyword) {
            if(keyword.startsWith('msgstr')) field = Number(form ?? 0);
            else field = keyword === 'msgid_plural' ? 'plural' : keyword;
            if(typeof field === 'number') entry.msgstr[field] = '';
            else entry[field] = '';
        }
        if(field === null) throw new Error(`line ${index + 1}: string without a keyword`);

        if(typeof field === 'number') entry.msgstr[field] += unescape(body);
        else entry[field] += unescape(body);
    });
    finish();

    const charset = /charset=([\w-]+)/i.exec(messages.get('') ?? '')?.[1];
    if(charset && !/^(utf-?8|ascii)$/i.test(charset))
        throw new Error(`unsupported charset ${charset}`);

    return messages;
}

// Header, table of originals, table of translations, then the strings; no hash table
function compileMo(messages) {
    // gettext looks messages up with a binary search over the bytes of the originals
    const entries = [...messages]
        .map(pair => pair.map(text => Buffer.from(text)))
        .sort(([a], [b]) => Buffer.compare(a, b));
    const count = entries.length;

    const tables = Buffer.alloc(28 + 16 * count);
    [0x950412de, 0, count, 28, 28 + 8 * count, 0, tables.length].forEach((value, index) =>
        tables.writeUInt32LE(value, index * 4)
    );

    const strings = [...entries.map(([key]) => key), ...entries.map(([, value]) => value)];
    let offset = tables.length;
    strings.forEach((text, index) => {
        tables.writeUInt32LE(text.length, 28 + index * 8);
        tables.writeUInt32LE(offset, 32 + index * 8);
        offset += text.length + 1;
    });

    const nul = Buffer.alloc(1);
    return Buffer.concat([tables, ...strings.flatMap(text => [text, nul])]);
}

const [input, output] = process.argv.slice(2);
if(!output) {
    console.error('usage: node po2mo.mjs input.po output.mo');
    process.exit(1);
}

try {
    writeFileSync(output, compileMo(parsePo(readFileSync(input, 'utf8'))));
} catch(e) {
    console.error(`error: ${input}: ${e.message}`);
    process.exit(1);
}
