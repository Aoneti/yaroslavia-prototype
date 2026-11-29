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
