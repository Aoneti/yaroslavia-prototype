#!/usr/bin/env node
/**
 * Сборка преднормализованного компактного индекса ОКН (data/okn-index.json)
 * и лениво подгружаемых чанков полных паспортов (data/okn-details/chunk-XX.json).
 *
 * Запуск: node scripts/build-okn-data.js [path/to/raw_okn.json]
 */

const fs = require('node:fs');
const path = require('node:path');
const { buildOknIndexAndChunks } = require('../js/okn-logic.js');

const ROOT = path.join(__dirname, '..');
const SOURCE_PATH = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(ROOT, 'data', 'okn_list.json');
const INDEX_OUT = path.join(ROOT, 'data', 'okn-index.json');
const DETAILS_DIR = path.join(ROOT, 'data', 'okn-details');
const CHUNK_SIZE = 100;

if (!fs.existsSync(SOURCE_PATH)) {
    console.error(`Исходный файл не найден: ${SOURCE_PATH}`);
    process.exit(1);
}

const rawList = JSON.parse(fs.readFileSync(SOURCE_PATH, 'utf8'));
const { indexPayload, chunks } = buildOknIndexAndChunks(rawList, CHUNK_SIZE);

fs.mkdirSync(DETAILS_DIR, { recursive: true });
for (const existing of fs.readdirSync(DETAILS_DIR)) {
    if (existing.endsWith('.json')) {
        fs.unlinkSync(path.join(DETAILS_DIR, existing));
    }
}

const indexJson = JSON.stringify(indexPayload);
fs.writeFileSync(INDEX_OUT, indexJson, 'utf8');

let totalChunkBytes = 0;
const chunkKeys = Object.keys(chunks).sort();
for (const key of chunkKeys) {
    const chunkJson = JSON.stringify(chunks[key]);
    totalChunkBytes += Buffer.byteLength(chunkJson, 'utf8');
    fs.writeFileSync(path.join(DETAILS_DIR, `chunk-${key}.json`), chunkJson, 'utf8');
}

console.log(
    `OKN build complete: ${indexPayload.records.length} records -> ` +
    `data/okn-index.json (${(Buffer.byteLength(indexJson, 'utf8') / 1024).toFixed(1)} KB), ` +
    `${chunkKeys.length} detail chunks (${(totalChunkBytes / 1024).toFixed(1)} KB total).`
);
