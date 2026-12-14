const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
    parseOknCoordinates,
    parseOknTypologies,
    sanitizeDocumentUrl,
    parseOknDocuments,
    extractOknMunicipality,
    parseOknDateRange,
    formatYearLabel,
    formatOknDateRange,
    doesDateRangeOverlap,
    yearToTimelineStopIndex,
    computeOknTimelineHistogram,
    OKN_TIMELINE_BUCKETS,
    OKN_TIMELINE_STOPS,
    classifyOknEra,
    normalizeOknRecord,
    buildOknIndexAndChunks,
    hydrateOknIndex,
    applyOknRecordDetails,
    filterOknRecords,
    sortOknRecords,
    computeOknDashboardStats
} = require('../js/okn-logic.js');

test('parseOknCoordinates: converts GeoJSON [lng, lat] point string to { lat, lng }', () => {
    const coords = parseOknCoordinates('{"coordinates":[39.896274580356355,57.62336270747278],"type":"Point"}');
    assert.ok(coords);
    assert.equal(coords.lat, 57.62336270747278);
    assert.equal(coords.lng, 39.896274580356355);

    assert.equal(parseOknCoordinates(''), null);
    assert.equal(parseOknCoordinates(null), null);
    assert.equal(parseOknCoordinates('invalid json'), null);
    assert.equal(parseOknCoordinates('{"coordinates":[200,95],"type":"Point"}'), null);
});

test('parseOknTypologies: parses JSON string array of typology objects', () => {
    const raw = '[{"id":1,"value":"Памятник археологии"},{"id":2,"value":"Памятник истории"}]';
    const result = parseOknTypologies(raw);
    assert.deepEqual(result, ['Памятник археологии', 'Памятник истории']);
    assert.deepEqual(parseOknTypologies(''), ['Не указана']);
    assert.deepEqual(parseOknTypologies(null), ['Не указана']);
});

test('parseOknDocuments and sanitizeDocumentUrl: preserve valid http(s) URLs and block unsafe schemes', () => {
    assert.equal(sanitizeDocumentUrl('https://okn-mk.mkrf.ru/maps/show/id/125058'), 'https://okn-mk.mkrf.ru/maps/show/id/125058');
    assert.equal(sanitizeDocumentUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeDocumentUrl('data:text/html,hi'), '');
    assert.equal(sanitizeDocumentUrl('not-a-url'), '');

    const rawDocs = JSON.stringify([
        {
            name: 'Постановление',
            number: '148',
            date: '2004-09-03',
            archive: { id: '124952', url: 'https://okn-mk.mkrf.ru/maps/show/id/124952' }
        },
        {
            name: 'Решение',
            number: '43',
            date: '1989-01-24',
            archive: { id: '1', url: 'javascript:void(0)' }
        }
    ]);
    const docs = parseOknDocuments(rawDocs);
    assert.equal(docs.length, 2);
    assert.equal(docs[0].url, 'https://okn-mk.mkrf.ru/maps/show/id/124952');
    assert.equal(docs[1].url, '');
});

test('extractOknMunicipality: identifies Yaroslavl Oblast cities and districts', () => {
    assert.equal(
        extractOknMunicipality('Ярославская область, г. Ярославль, ул. Советская, д. 14', 'Дом жилой'),
        'Ярославль'
    );
    assert.equal(
        extractOknMunicipality('Ярославская область, г. Рыбинск, ул. Крестовая, д. 25', 'Здание биржи'),
        'Рыбинск'
    );
    assert.equal(
        extractOknMunicipality('Ярославская область, Ростовский район, г. Ростов, Кремль', 'Успенский собор'),
        'Ростов Великий и район'
    );
    assert.equal(
        extractOknMunicipality('', 'Городище у села Борисоглебское'),
        'Адрес не указан (археология)'
    );
});

test('classifyOknEra: categorizes creation dates into historical eras', () => {
    assert.equal(classifyOknEra('IV - III тыс. до н. э.', ['Памятник археологии']), 'Древность и археология');
    assert.equal(classifyOknEra('XVI в.', ['Памятник градостроительства и архитектуры']), 'Древняя Русь (X–XVI вв.)');
    assert.equal(classifyOknEra('1684 г.', ['Памятник градостроительства и архитектуры']), 'XVII век');
    assert.equal(classifyOknEra('конец XVIII в.', ['Памятник градостроительства и архитектуры']), 'XVIII век');
    assert.equal(classifyOknEra('1856 г., вторая половина XIX в.', ['Памятник градостроительства и архитектуры']), 'XIX век');
    assert.equal(classifyOknEra('1912 г.', ['Памятник истории']), 'XX век');
});

test('buildOknIndexAndChunks, hydrateOknIndex, and applyOknRecordDetails preserve full record fidelity', () => {
    const sampleRaw = [
        {
            'Объект': 'Успенский собор',
            'Номер в реестре': '761410000000001',
            'учетный номер': '76-1',
            'Полный адрес': 'Ярославская область, г. Ростов, Кремль',
            'Категория историко-культурного значения': 'Федерального значения',
            'Вид объекта': 'Памятник',
            'Id-общая видовая принадлежность': '[{"id":1,"value":"Памятник градостроительства и архитектуры"}]',
            'На карте': '{"coordinates":[39.4148,57.1856],"type":"Point"}',
            'дата создания': 'XVI в.',
            'описание предмета охраны': 'Объемно-пространственная композиция собора',
            'Принадлежность к Юнеско': 'Да',
            'Особо ценный объект': 'Да',
            'Принадлежность к ВОВ': 'Нет',
            'наименование документа': JSON.stringify([
                {
                    name: 'Постановление',
                    number: '1327',
                    date: '1960-08-30',
                    archive: { url: 'https://okn-mk.mkrf.ru/maps/show/id/1001' }
                }
            ])
        }
    ];

    const direct = normalizeOknRecord(sampleRaw[0], 0);
    const { indexPayload, chunks } = buildOknIndexAndChunks(sampleRaw, 100);
    const hydrated = hydrateOknIndex(indexPayload);

    assert.equal(hydrated.length, 1);
    assert.equal(hydrated[0].name, direct.name);
    assert.equal(hydrated[0].municipality, 'Ростов Великий и район');
    assert.equal(hydrated[0].era, 'Древняя Русь (X–XVI вв.)');
    assert.equal(hydrated[0].isUnesco, true);
    assert.equal(hydrated[0].docCount, 1);
    assert.equal(hydrated[0].detailsLoaded, false);

    applyOknRecordDetails(hydrated[0], chunks['00'][0]);
    assert.equal(hydrated[0].detailsLoaded, true);
    assert.equal(hydrated[0].protectionSubject, direct.protectionSubject);
    assert.equal(hydrated[0].documents.length, 1);
    assert.equal(hydrated[0].documents[0].url, 'https://okn-mk.mkrf.ru/maps/show/id/1001');
});

test('pre-built data/okn-index.json and data/okn-details chunks are compact, complete, and include valid document URLs', () => {
    const indexPath = path.join(__dirname, '..', 'data', 'okn-index.json');
    const detailsDir = path.join(__dirname, '..', 'data', 'okn-details');
    const indexStat = fs.statSync(indexPath);

    // Compact pre-normalized index must stay well under 1 MB (vs 16 MB raw JSON)
    assert.ok(indexStat.size < 800 * 1024, `Expected compact index < 800 KB, got ${indexStat.size} bytes`);

    const indexPayload = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
    const records = hydrateOknIndex(indexPayload);
    const stats = computeOknDashboardStats(records);

    assert.equal(stats.total, 2484);
    assert.equal(stats.withCoords, 1086);
    assert.equal(stats.withoutCoords, 2484 - 1086);
    assert.equal(stats.unesco, 27);
    assert.equal(stats.wwii, 52);
    assert.ok(Array.isArray(stats.byCategory));
    assert.ok(Array.isArray(stats.byMunicipality));

    // Filter only records with map coordinates
    const onlyOnMap = filterOknRecords(records, { onlyWithCoords: true });
    assert.equal(onlyOnMap.length, 1086);
    assert.ok(onlyOnMap.every((r) => r.hasCoords));

    // Filter UNESCO records
    const onlyUnesco = filterOknRecords(records, { onlyUnesco: true });
    assert.equal(onlyUnesco.length, 27);

    // Search filter
    const searchRostov = filterOknRecords(records, { search: 'Кремль' });
    assert.ok(searchRostov.length > 0);

    // Sort check
    const sortedAsc = sortOknRecords(onlyUnesco, 'name-asc');
    assert.ok(sortedAsc[0].name.localeCompare(sortedAsc[sortedAsc.length - 1].name, 'ru') <= 0);

    // Verify lazy detail chunks contain valid document URLs
    const chunkFiles = fs.readdirSync(detailsDir).filter((f) => f.endsWith('.json'));
    assert.equal(chunkFiles.length, 25);

    const recordWithDocs = records.find((r) => r.docCount > 0);
    assert.ok(recordWithDocs, 'Expected at least one record with documents');
    const chunkData = JSON.parse(
        fs.readFileSync(path.join(detailsDir, `chunk-${recordWithDocs.chunkId}.json`), 'utf-8')
    );
    applyOknRecordDetails(recordWithDocs, chunkData[recordWithDocs.id]);
    assert.ok(recordWithDocs.documents.length > 0);
    assert.ok(
        recordWithDocs.documents.some((d) => d.url.startsWith('https://')),
        'Expected valid https document URL in hydrated detail chunk'
    );
});

test('parseOknDateRange: covers core required Russian heritage date formats and preserves raw string', () => {
    assert.deepEqual(parseOknDateRange('кон. XVIII — нач. XIX в.'), {
        start: 1790,
        end: 1810,
        precision: 'circa',
        raw: 'кон. XVIII — нач. XIX в.'
    });
    assert.deepEqual(parseOknDateRange('1907 г.'), {
        start: 1907,
        end: 1907,
        precision: 'exact',
        raw: '1907 г.'
    });
    assert.deepEqual(parseOknDateRange('кон. XVIII в.'), {
        start: 1790,
        end: 1800,
        precision: 'circa',
        raw: 'кон. XVIII в.'
    });
    assert.deepEqual(parseOknDateRange('рубеж XIX–XX'), {
        start: 1890,
        end: 1910,
        precision: 'circa',
        raw: 'рубеж XIX–XX'
    });
    assert.deepEqual(parseOknDateRange('вторая половина XIX'), {
        start: 1851,
        end: 1900,
        precision: 'circa',
        raw: 'вторая половина XIX'
    });
    assert.deepEqual(parseOknDateRange('1850-е'), {
        start: 1850,
        end: 1859,
        precision: 'decade',
        raw: '1850-е'
    });
});

test('parseOknDateRange: handles real registry edge cases (Cyrillic homoglyphs, Arabic centuries, thirds/quarters, decades, multi-stage, BCE millennia)', () => {
    // Cyrillic Х in Roman numerals & missing space before "в."
    assert.deepEqual(parseOknDateRange('начало ХХ в.'), {
        start: 1901,
        end: 1910,
        precision: 'circa',
        raw: 'начало ХХ в.'
    });
    assert.deepEqual(parseOknDateRange('вторая половина XVIIIв.'), {
        start: 1751,
        end: 1800,
        precision: 'circa',
        raw: 'вторая половина XVIIIв.'
    });
    assert.deepEqual(parseOknDateRange('конец XIXв. - начало XXв.'), {
        start: 1890,
        end: 1910,
        precision: 'circa',
        raw: 'конец XIXв. - начало XXв.'
    });

    // Arabic centuries & Latin "o" typo in "пoл."
    assert.deepEqual(parseOknDateRange('кон. 18 в. - нач. 19 в.'), {
        start: 1790,
        end: 1810,
        precision: 'circa',
        raw: 'кон. 18 в. - нач. 19 в.'
    });
    assert.deepEqual(parseOknDateRange('1-я пoл.19 в.'), {
        start: 1801,
        end: 1850,
        precision: 'circa',
        raw: '1-я пoл.19 в.'
    });

    // Thirds, quarters, spaced ordinals, decades inside centuries, exact year ranges
    assert.deepEqual(parseOknDateRange('первая четверть XIX в.'), {
        start: 1801,
        end: 1825,
        precision: 'circa',
        raw: 'первая четверть XIX в.'
    });
    assert.deepEqual(parseOknDateRange('последняя треть XIX в.'), {
        start: 1867,
        end: 1900,
        precision: 'circa',
        raw: 'последняя треть XIX в.'
    });
    assert.deepEqual(parseOknDateRange('1798 г., 2 -я половина XIX в.'), {
        start: 1798,
        end: 1900,
        precision: 'circa',
        raw: '1798 г., 2 -я половина XIX в.'
    });
    assert.deepEqual(parseOknDateRange('начало 60-х годов XIX в.'), {
        start: 1860,
        end: 1863,
        precision: 'circa',
        raw: 'начало 60-х годов XIX в.'
    });
    assert.deepEqual(parseOknDateRange('1860- е гг.'), {
        start: 1860,
        end: 1869,
        precision: 'decade',
        raw: '1860- е гг.'
    });
    assert.deepEqual(parseOknDateRange('1830-е - 1850-е гг.'), {
        start: 1830,
        end: 1859,
        precision: 'decade',
        raw: '1830-е - 1850-е гг.'
    });
    assert.deepEqual(parseOknDateRange('1810 - 1850-е гг.'), {
        start: 1810,
        end: 1859,
        precision: 'decade',
        raw: '1810 - 1850-е гг.'
    });
    assert.deepEqual(parseOknDateRange('1927 - 1928 гг.'), {
        start: 1927,
        end: 1928,
        precision: 'range',
        raw: '1927 - 1928 гг.'
    });
    assert.deepEqual(parseOknDateRange('1877 г., арх. Яровицкий И.Ф.'), {
        start: 1877,
        end: 1877,
        precision: 'exact',
        raw: '1877 г., арх. Яровицкий И.Ф.'
    });

    // Multi-stage & cross-era archaeological millennia
    assert.deepEqual(parseOknDateRange('II тыс. до н.э.'), {
        start: -2000,
        end: -1001,
        precision: 'millennium',
        raw: 'II тыс. до н.э.'
    });
    assert.deepEqual(parseOknDateRange('VII-VI тыс. до н.э. - I тыс. до н.э.'), {
        start: -7000,
        end: -1,
        precision: 'millennium',
        raw: 'VII-VI тыс. до н.э. - I тыс. до н.э.'
    });
    assert.deepEqual(parseOknDateRange('VI-IV тыс. до н.э.-I тыс. н.э.'), {
        start: -6000,
        end: 1000,
        precision: 'millennium',
        raw: 'VI-IV тыс. до н.э.-I тыс. н.э.'
    });
    assert.deepEqual(parseOknDateRange('эпоха мезолита'), {
        start: -10000,
        end: -6000,
        precision: 'millennium',
        raw: 'эпоха мезолита'
    });

    // Empty / unparseable inputs return precision: 'unknown'
    assert.deepEqual(parseOknDateRange(''), {
        start: null,
        end: null,
        precision: 'unknown',
        raw: ''
    });
    assert.deepEqual(parseOknDateRange('неизвестно'), {
        start: null,
        end: null,
        precision: 'unknown',
        raw: 'неизвестно'
    });
});

test('doesDateRangeOverlap and filterOknRecords: cross-century ranges match BOTH centuries instead of being truncated', () => {
    const bridgeRec = normalizeOknRecord({
        'Объект': 'Усадьба на рубеже веков',
        'дата создания': 'кон. XVIII — нач. XIX в.',
        'Полный адрес': 'Ярославская область, г. Ярославль'
    }, 0);
    const exact1907 = normalizeOknRecord({
        'Объект': 'Дом 1907 года',
        'дата создания': '1907 г.',
        'Полный адрес': 'Ярославская область, г. Ярославль'
    }, 1);
    const undated = normalizeOknRecord({
        'Объект': 'Памятник без даты',
        'дата создания': '',
        'Полный адрес': 'Ярославская область, г. Ярославль'
    }, 2);

    const list = [bridgeRec, exact1907, undated];

    // 1790–1810 must match BOTH XVIII century (1701–1800) AND XIX century (1801–1900)
    assert.equal(doesDateRangeOverlap(bridgeRec.dateRange, 1701, 1800), true);
    assert.equal(doesDateRangeOverlap(bridgeRec.dateRange, 1801, 1900), true);
    assert.equal(doesDateRangeOverlap(bridgeRec.dateRange, 1901, 2000), false);

    assert.equal(filterOknRecords(list, { yearFrom: 1701, yearTo: 1800 }).length, 1);
    assert.equal(filterOknRecords(list, { yearFrom: 1801, yearTo: 1900 }).length, 1);
    assert.equal(filterOknRecords(list, { yearFrom: 1900, yearTo: 1910 }).length, 1);
    assert.equal(filterOknRecords(list, { yearFrom: 1900, yearTo: 1910 })[0].name, 'Дом 1907 года');

    // Legacy era filter also uses overlap semantics for cross-century records
    assert.equal(filterOknRecords(list, { era: 'XVIII век' }).length, 1);
    assert.equal(filterOknRecords(list, { era: 'XIX век' }).length, 1);

    // Chronological sorting puts dated objects in order and undated at the end
    const asc = sortOknRecords(list, 'year-asc');
    assert.equal(asc[0].name, 'Усадьба на рубеже веков');
    assert.equal(asc[1].name, 'Дом 1907 года');
    assert.equal(asc[2].name, 'Памятник без даты');

    const desc = sortOknRecords(list, 'year-desc');
    assert.equal(desc[0].name, 'Дом 1907 года');
    assert.equal(desc[1].name, 'Усадьба на рубеже веков');
    assert.equal(desc[2].name, 'Памятник без даты');

    // Formatting and stop index helpers
    assert.equal(formatYearLabel(-2000), '2000 до н.э.');
    assert.equal(formatOknDateRange(bridgeRec.dateRange), '1790–1810 гг. (прибл.)');
    assert.equal(formatOknDateRange(exact1907.dateRange), '1907 г.');
    assert.equal(OKN_TIMELINE_STOPS[yearToTimelineStopIndex(1900)], 1900);
});

test('parseOknDateRange: fixes Roman/Arabic ordinal prefixes, year ranges with "г.", parenthetical and space-separated multi-stage dates', () => {
    // Roman & Arabic ordinal prefixes before пол./четв. must not be mistaken for I century AD
    assert.deepEqual(parseOknDateRange('XVIII - I пол. XIX вв.'), {
        start: 1701,
        end: 1850,
        precision: 'century',
        raw: 'XVIII - I пол. XIX вв.'
    });
    assert.deepEqual(parseOknDateRange('XVIII -  I пол. XIX вв.'), {
        start: 1701,
        end: 1850,
        precision: 'century',
        raw: 'XVIII -  I пол. XIX вв.'
    });
    assert.deepEqual(parseOknDateRange('XI - 1 пол. XIII вв.'), {
        start: 1001,
        end: 1250,
        precision: 'century',
        raw: 'XI - 1 пол. XIII вв.'
    });
    assert.deepEqual(parseOknDateRange('1-ая пол. XIX в.'), {
        start: 1801,
        end: 1850,
        precision: 'circa',
        raw: '1-ая пол. XIX в.'
    });
    assert.deepEqual(parseOknDateRange('пер. пол. XIX в.'), {
        start: 1801,
        end: 1850,
        precision: 'circa',
        raw: 'пер. пол. XIX в.'
    });
    assert.deepEqual(parseOknDateRange('2-ая пол. XVIII в.'), {
        start: 1751,
        end: 1800,
        precision: 'circa',
        raw: '2-ая пол. XVIII в.'
    });
    assert.deepEqual(parseOknDateRange('2-ая четв. XIX в.'), {
        start: 1826,
        end: 1850,
        precision: 'circa',
        raw: '2-ая четв. XIX в.'
    });
    assert.deepEqual(parseOknDateRange('1-ая половина XIX в.-1880-е гг.'), {
        start: 1801,
        end: 1889,
        precision: 'circa',
        raw: '1-ая половина XIX в.-1880-е гг.'
    });

    // Year ranges with "г." on left-hand side
    assert.deepEqual(parseOknDateRange('1878 г. - 1913 г.'), {
        start: 1878,
        end: 1913,
        precision: 'range',
        raw: '1878 г. - 1913 г.'
    });
    assert.deepEqual(parseOknDateRange('1846г.  - 1849г.'), {
        start: 1846,
        end: 1849,
        precision: 'range',
        raw: '1846г.  - 1849г.'
    });
    assert.deepEqual(parseOknDateRange('1879 г. – 1950-е гг.'), {
        start: 1879,
        end: 1959,
        precision: 'decade',
        raw: '1879 г. – 1950-е гг.'
    });

    // Parenthetical and space-separated multi-stage dates
    assert.deepEqual(parseOknDateRange('1932-1936 гг. (1880-е гг.)'), {
        start: 1880,
        end: 1936,
        precision: 'decade',
        raw: '1932-1936 гг. (1880-е гг.)'
    });
    assert.deepEqual(parseOknDateRange('1872 г. - 1876 г. (конец XVIII в., середина XIX в., 1915 г.)'), {
        start: 1790,
        end: 1915,
        precision: 'circa',
        raw: '1872 г. - 1876 г. (конец XVIII в., середина XIX в., 1915 г.)'
    });
    assert.deepEqual(parseOknDateRange('1792 – 1798 гг. 1862 г.'), {
        start: 1792,
        end: 1862,
        precision: 'range',
        raw: '1792 – 1798 гг. 1862 г.'
    });
    assert.deepEqual(parseOknDateRange('середина XIX в. 1907 г.'), {
        start: 1840,
        end: 1907,
        precision: 'circa',
        raw: 'середина XIX в. 1907 г.'
    });
    assert.deepEqual(parseOknDateRange('конец XVIII вв. первая половина XIX в., вторая половина  XIX в.'), {
        start: 1790,
        end: 1900,
        precision: 'circa',
        raw: 'конец XVIII вв. первая половина XIX в., вторая половина  XIX в.'
    });
});

test('full 2,484-record data/okn-index.json v2 has precomputed dateRanges with 100% coverage and no misparsed years/centuries', () => {
    const indexPath = path.join(__dirname, '..', 'data', 'okn-index.json');
    const indexPayload = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
    assert.equal(indexPayload.version, 2);

    const records = hydrateOknIndex(indexPayload);
    const nonEmpty = records.filter((r) => r.date && r.date.trim().length > 0);
    const parsed = nonEmpty.filter((r) => r.dateRange && Number.isFinite(r.dateRange.start) && Number.isFinite(r.dateRange.end));

    assert.equal(parsed.length, nonEmpty.length, 'Every non-empty date in OKN registry must parse into a valid range');
    for (const r of parsed) {
        assert.ok(r.dateRange.start <= r.dateRange.end, `Expected start <= end for "${r.date}"`);
        assert.equal(r.dateRange.raw, r.date, 'raw string must be preserved verbatim');

        // Precomputed index must stay strictly in sync with parseOknDateRange
        const fresh = parseOknDateRange(r.date);
        assert.equal(r.dateRange.start, fresh.start, `Index start mismatch for "${r.date}"`);
        assert.equal(r.dateRange.end, fresh.end, `Index end mismatch for "${r.date}"`);

        // Every explicit 4-digit year (unless inside a modified decade like "конец 1870-х") must fall within [start, end]
        const yrs = [...r.date.matchAll(/(?<!\d)(1[0-9]{3}|20[0-2][0-9])(?!\d)/g)].map((m) => Number(m[1]));
        for (const y of yrs) {
            const isDecadeMod = new RegExp(`(кон|нач|сер|втор|полов|четв|трет)[^,;()\\d]{0,25}${y}\\s*-?\\s*[хxе]`, 'i').test(r.date);
            if (!isDecadeMod) {
                assert.ok(
                    y >= r.dateRange.start && y <= r.dateRange.end,
                    `Year ${y} outside normalized range [${r.dateRange.start}, ${r.dateRange.end}] for "${r.date}"`
                );
            }
        }
    }

    const xviiiHalfXix = records.find((r) => /XVIII\s*-\s*I\s+пол\.\s*XIX/i.test(r.date));
    assert.ok(xviiiHalfXix, 'Expected XVIII - I пол. XIX record in prebuilt index');
    assert.equal(xviiiHalfXix.dateRange.start, 1701);
    assert.equal(xviiiHalfXix.dateRange.end, 1850);

    const hist = computeOknTimelineHistogram(records);
    assert.equal(hist.buckets.length, OKN_TIMELINE_BUCKETS.length);
    assert.equal(hist.datedCount, nonEmpty.length);
    assert.equal(hist.datedCount + hist.undatedCount, records.length);
    assert.ok(hist.buckets.every((b) => b.count > 0), 'Every chronological bucket in Yaroslavl registry should have monuments');
});
