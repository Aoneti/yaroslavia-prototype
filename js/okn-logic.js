// Чистая логика парсинга, нормализации, фильтрации и аналитики реестра ОКН (okn_list.json)
(function (global) {
    // Парсинг поля "На карте": '{"coordinates":[39.896274580356355,57.62336270747278],"type":"Point"}'
    function parseOknCoordinates(rawMapField) {
        if (!rawMapField || typeof rawMapField !== 'string') return null;
        const trimmed = rawMapField.trim();
        if (!trimmed) return null;
        try {
            const parsed = JSON.parse(trimmed);
            if (!parsed || !Array.isArray(parsed.coordinates) || parsed.coordinates.length < 2) {
                return null;
            }
            const lng = Number(parsed.coordinates[0]);
            const lat = Number(parsed.coordinates[1]);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            // Координаты Ярославской области и сопредельных территорий
            if (lat < 55.0 || lat > 61.0 || lng < 35.0 || lng > 43.0) return null;
            return { lat, lng };
        } catch {
            return null;
        }
    }

    // Парсинг поля "Id-общая видовая принадлежность"
    function parseOknTypologies(rawField) {
        if (!rawField || typeof rawField !== 'string') return ['Не указана'];
        const trimmed = rawField.trim();
        if (!trimmed) return ['Не указана'];
        try {
            const arr = JSON.parse(trimmed);
            if (!Array.isArray(arr) || arr.length === 0) return ['Не указана'];
            const values = arr
                .map(item => (item && typeof item.value === 'string' ? item.value.trim() : ''))
                .filter(Boolean);
            return values.length > 0 ? Array.from(new Set(values)) : ['Не указана'];
        } catch {
            return ['Не указана'];
        }
    }

    // Безопасная валидация внешних ссылок на документы (только http/https)
    function sanitizeDocumentUrl(rawUrl) {
        if (typeof rawUrl !== 'string') return '';
        const trimmed = rawUrl.trim();
        if (!trimmed) return '';
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                return parsed.href;
            }
            return '';
        } catch {
            return '';
        }
    }

    // Парсинг документов
    function parseOknDocuments(rawField) {
        if (!rawField || typeof rawField !== 'string') return [];
        const trimmed = rawField.trim();
        if (!trimmed) return [];
        try {
            const arr = JSON.parse(trimmed);
            if (!Array.isArray(arr)) return [];
            return arr
                .filter(d => d && (d.name || d.number || d.date))
                .map(d => ({
                    name: d.name || 'Документ',
                    number: d.number || '',
                    date: d.date || '',
                    url: sanitizeDocumentUrl(d.archive && d.archive.url ? d.archive.url : (d.url || ''))
                }));
        } catch {
            return [];
        }
    }

    // Определение города или района по адресу
    function extractOknMunicipality(address, objectName) {
        const addr = (address || '').trim();
        if (!addr) {
            return 'Адрес не указан (археология)';
        }
        const source = `${addr} ${objectName || ''}`;
        if (/ярославский\s+(р-н|район|муниципальный)/i.test(addr)) return 'Ярославский район';
        if (/рыбинский\s+(р-н|район|муниципальный)/i.test(addr)) return 'Рыбинский район';
        if (/(г\.\s*ярославль|город\s+ярославль|^ярославская\s+область,\s*г\.?\s*ярославль|ярославль\s*,)/i.test(addr)) return 'Ярославль';
        if (/(г\.\s*рыбинск|город\s+рыбинск|рыбинск\s*,)/i.test(addr)) return 'Рыбинск';
        if (/переслав/i.test(source)) return 'Переславль-Залесский';
        if (/ростов/i.test(source)) return 'Ростов Великий и район';
        if (/углич/i.test(source)) return 'Углич и район';
        if (/тутаев|романов-борисоглеб/i.test(source)) return 'Тутаев и район';
        if (/некрасовск/i.test(source)) return 'Некрасовский район';
        if (/данилов/i.test(source)) return 'Данилов и район';
        if (/гаврилов-ям|гаврилов\s+ям/i.test(source)) return 'Гаврилов-Ям и район';
        if (/любим/i.test(source)) return 'Любим и район';
        if (/борисоглеб/i.test(source)) return 'Борисоглебский район';
        if (/мышкин/i.test(source)) return 'Мышкин и район';
        if (/пошехон/i.test(source)) return 'Пошехонье и район';
        if (/большесельск/i.test(source)) return 'Большесельский район';
        if (/брейтов/i.test(source)) return 'Брейтовский район';
        if (/некоуз/i.test(source)) return 'Некоузский район';
        if (/первомайск/i.test(source)) return 'Первомайский район';
        if (/ярославл/i.test(addr)) return 'Ярославль';
        if (/рыбинск/i.test(addr)) return 'Рыбинск';
        return 'Прочие территории области';
    }

    // === НОРМАЛИЗАЦИЯ ДАТИРОВОК И ТАЙМЛАЙН ===
    const ROMAN_VALUES = { I: 1, V: 5, X: 10, L: 50 };

    function parseRomanNumeral(token) {
        if (!token || typeof token !== 'string') return null;
        const normalized = token
            .trim()
            .toUpperCase()
            .replace(/Х/g, 'X')
            .replace(/І/g, 'I');
        if (!/^[IVXL]+$/.test(normalized)) return null;
        let total = 0;
        let prev = 0;
        for (let i = normalized.length - 1; i >= 0; i--) {
            const val = ROMAN_VALUES[normalized[i]];
            if (!val) return null;
            if (val < prev) total -= val;
            else total += val;
            prev = val;
        }
        return total > 0 && total <= 21 ? total : null;
    }

    function normalizeDateText(raw) {
        let s = String(raw == null ? '' : raw).trim();
        if (!s) return '';
        // Заменяем все типы тире на дефис
        s = s.replace(/[–—−]/g, '-');
        // Исправляем латинскую 'o'/'c' внутри кириллических слов (например, "1-я пoл.19 в.")
        s = s.replace(/([а-яёА-ЯЁ])o([а-яёА-ЯЁ])/g, '$1о$2');
        s = s.replace(/([а-яёА-ЯЁ])c([а-яёА-ЯЁ])/g, '$1с$2');
        // Отделяем слитное "в." / "вв." от цифр и римских числительных ("XVIIIв." -> "XVIII в.", "19в." -> "19 в.")
        s = s.replace(/([IVXХІ\d])(в{1,2}\.?)(?=$|[\s.,;)/-])/gi, '$1 $2');
        // Убираем лишние пробелы в порядковых и десятилетиях: "2 -я" -> "2-я", "1860- е" -> "1860-е"
        s = s.replace(/(\d{1,4})\s*-\s*(я|ая|ья|й|го|е|х)(?=$|[\s.,;)/-])/gi, '$1-$2');
        // Нормализуем кириллические Х/І внутри римских числительных (не трогая окончания "-х")
        s = s.replace(/(^|[\s(.,;/-])([IVXХІ]{1,6})(?=$|[\s).,;/-])/g, (m, prefix, tok) => {
            if (/^[IVXХІ]+$/.test(tok)) {
                return prefix + tok.replace(/Х/g, 'X').replace(/І/g, 'I');
            }
            return m;
        });
        // Нормализуем "до н. э." / "н. э."
        s = s.replace(/до\s*н\.?\s*э\.?/gi, 'до н.э.');
        s = s.replace(/(?<!до\s)н\.?\s*э\.?/gi, 'н.э.');
        return s.replace(/\s+/g, ' ').trim();
    }

    function detectSubCenturyModifier(text) {
        const t = (text || '').trim();
        if (!t) return null;
        if (/(?:^|[\s,;(.-])(?:1(?:-(?:ая|я|ой))?|I(?![IVX])|перв(?:ая|ой|ые|\.?)|пер\.)\s*четв/i.test(t)) return 'q1';
        if (/(?:^|[\s,;(.-])(?:2(?:-(?:ая|я|ой))?|II(?![IVX])|втор(?:ая|ой|\.?))\s*четв/i.test(t)) return 'q2';
        if (/(?:^|[\s,;(.-])(?:3(?:-(?:ья|я|ей))?|III(?![IVX])|трет(?:ья|ьей|\.?))\s*четв/i.test(t)) return 'q3';
        if (/(?:^|[\s,;(.-])(?:4(?:-(?:ая|я|ой))?|IV(?![IVX])|четв[её]рт(?:ая|ой|\.?)|последн(?:яя|ей|\.?)|посл\.?)\s*четв/i.test(t)) return 'q4';
        if (/(?:^|[\s,;(.-])(?:1(?:-(?:ая|я|ой))?|I(?![IVX])|перв(?:ая|ой|\.?)|пер\.)\s*трет/i.test(t)) return 't1';
        if (/(?:^|[\s,;(.-])(?:2(?:-(?:ая|я|ой))?|II(?![IVX])|втор(?:ая|ой|\.?))\s*трет/i.test(t)) return 't2';
        if (/(?:^|[\s,;(.-])(?:3(?:-(?:ья|я|ей))?|III(?![IVX])|трет(?:ья|ьей|\.?)|последн(?:яя|ей|\.?)|посл\.?)\s*трет/i.test(t)) return 't3';
        if (/(?:^|[\s,;(.-])(?:1(?:-(?:ая|я|ой))?|I(?![IVX])|перв(?:ая|ой|\.?)|пер\.)\s*пол/i.test(t)) return 'h1';
        if (/(?:^|[\s,;(.-])(?:2(?:-(?:ая|я|ой))?|II(?![IVX])|втор(?:ая|ой|\.?))\s*пол/i.test(t)) return 'h2';
        if (/(?:^|[\s,;(.-])(?:начал[оае]|нач\.?)(?=$|[\s\dIVX.,;-])/i.test(t)) return 'start';
        if (/(?:^|[\s,;(.-])(?:середин[аеы]|сер\.?)(?=$|[\s\dIVX.,;-])/i.test(t)) return 'mid';
        if (/(?:^|[\s,;(.-])(?:конец|конц[ае]|кон\.?)(?=$|[\s\dIVX.,;-])/i.test(t)) return 'end';
        return null;
    }

    // Удаляем порядковый модификатор ("I пол.", "2-ая четв.", "1 пол.") перед поиском номера века,
    // чтобы "I" в "I пол. XIX в." не распознавался как I век н.э.
    function stripOrdinalModifierPrefix(text) {
        return String(text || '').replace(
            /(?:^|[\s,;(.-])(?:[1-4](?:-(?:ая|ья|я|ой|ей))?|I{1,3}|IV|перв(?:ая|ой|ые|\.?)|пер\.|втор(?:ая|ой|\.?)|трет(?:ья|ьей|\.?)|четв[её]рт(?:ая|ой|\.?)|последн(?:яя|ей|\.?)|посл\.?)\s*(?:пол(?:овин[аеы]|ов\.?|\.?)|четв(?:ерт[ьи]|\.?)|трет[ьи]\.?)/gi,
            ' '
        ).trim();
    }

    function centurySpan(centuryNum, modifier, isBce) {
        if (!Number.isFinite(centuryNum) || centuryNum < 1 || centuryNum > 21) return null;
        if (isBce) {
            const startBase = -centuryNum * 100;
            const endBase = -(centuryNum - 1) * 100 - 1;
            const span = endBase - startBase;
            if (!modifier) return { start: startBase, end: endBase, precision: 'century' };
            if (modifier === 'start') return { start: startBase, end: startBase + 20, precision: 'circa' };
            if (modifier === 'end') return { start: endBase - 20, end: endBase, precision: 'circa' };
            if (modifier === 'mid') return { start: startBase + 40, end: startBase + 60, precision: 'circa' };
            if (modifier === 'h1') return { start: startBase, end: startBase + Math.floor(span / 2), precision: 'circa' };
            if (modifier === 'h2') return { start: startBase + Math.floor(span / 2) + 1, end: endBase, precision: 'circa' };
            return { start: startBase, end: endBase, precision: 'circa' };
        }

        const base = (centuryNum - 1) * 100;
        switch (modifier) {
            case 'start': return { start: base + 1, end: base + 10, precision: 'circa' };
            case 'mid':   return { start: base + 40, end: base + 60, precision: 'circa' };
            case 'end':   return { start: base + 90, end: base + 100, precision: 'circa' };
            case 'h1':    return { start: base + 1, end: base + 50, precision: 'circa' };
            case 'h2':    return { start: base + 51, end: base + 100, precision: 'circa' };
            case 't1':    return { start: base + 1, end: base + 33, precision: 'circa' };
            case 't2':    return { start: base + 34, end: base + 66, precision: 'circa' };
            case 't3':    return { start: base + 67, end: base + 100, precision: 'circa' };
            case 'q1':    return { start: base + 1, end: base + 25, precision: 'circa' };
            case 'q2':    return { start: base + 26, end: base + 50, precision: 'circa' };
            case 'q3':    return { start: base + 51, end: base + 75, precision: 'circa' };
            case 'q4':    return { start: base + 76, end: base + 100, precision: 'circa' };
            default:      return { start: base + 1, end: base + 100, precision: 'century' };
        }
    }

    function millenniumSpan(millNum, modifier, isBce) {
        if (!Number.isFinite(millNum) || millNum < 1 || millNum > 20) return null;
        const startBase = isBce ? -millNum * 1000 : (millNum - 1) * 1000 + 1;
        const endBase = isBce ? -(millNum - 1) * 1000 - 1 : millNum * 1000;
        if (modifier === 'start') return { start: startBase, end: startBase + 250, precision: 'millennium' };
        if (modifier === 'end') return { start: endBase - 250, end: endBase, precision: 'millennium' };
        if (modifier === 'mid') return { start: startBase + 350, end: startBase + 650, precision: 'millennium' };
        if (modifier === 'h1') return { start: startBase, end: startBase + 499, precision: 'millennium' };
        if (modifier === 'h2') return { start: startBase + 500, end: endBase, precision: 'millennium' };
        return { start: startBase, end: endBase, precision: 'millennium' };
    }

    function applyDecadeModifier(decadeStart, modifier) {
        if (!modifier) return { start: decadeStart, end: decadeStart + 9, precision: 'decade' };
        if (modifier === 'start') return { start: decadeStart, end: decadeStart + 3, precision: 'circa' };
        if (modifier === 'mid') return { start: decadeStart + 4, end: decadeStart + 6, precision: 'circa' };
        if (modifier === 'end') return { start: decadeStart + 7, end: decadeStart + 9, precision: 'circa' };
        if (modifier === 'h1') return { start: decadeStart, end: decadeStart + 4, precision: 'circa' };
        if (modifier === 'h2') return { start: decadeStart + 5, end: decadeStart + 9, precision: 'circa' };
        return { start: decadeStart, end: decadeStart + 9, precision: 'circa' };
    }

    function precisionRank(p) {
        switch (p) {
            case 'exact': return 1;
            case 'range': return 2;
            case 'decade': return 3;
            case 'circa': return 4;
            case 'century': return 5;
            case 'millennium': return 6;
            default: return 7;
        }
    }

    function combineSpans(spans) {
        const valid = spans.filter(s => s && Number.isFinite(s.start) && Number.isFinite(s.end));
        if (valid.length === 0) return null;
        if (valid.length === 1) {
            const s = valid[0];
            return {
                start: Math.min(s.start, s.end),
                end: Math.max(s.start, s.end),
                precision: s.precision
            };
        }
        let minStart = Infinity;
        let maxEnd = -Infinity;
        let maxRank = 0;
        let precision = 'range';
        let allExact = true;

        for (const s of valid) {
            const lo = Math.min(s.start, s.end);
            const hi = Math.max(s.start, s.end);
            if (lo < minStart) minStart = lo;
            if (hi > maxEnd) maxEnd = hi;
            if (s.precision !== 'exact') allExact = false;
            const r = precisionRank(s.precision);
            if (r > maxRank) {
                maxRank = r;
                precision = s.precision;
            }
        }
        if (allExact) {
            precision = minStart === maxEnd ? 'exact' : 'range';
        }
        return { start: minStart, end: maxEnd, precision };
    }

    function parseMillenniumToken(str, fallbackBce) {
        const isBce = /до\s*н\.э\./i.test(str) ? true : (/н\.э\./i.test(str) ? false : Boolean(fallbackBce));
        const mod = detectSubCenturyModifier(str);
        const cleaned = stripOrdinalModifierPrefix(str);
        const mRoman = cleaned.match(/(?:^|[\s.,;(/-])([IVX]{1,5})(?=$|[\s.,;)/-])/);
        const mArabic = cleaned.match(/(?:^|[\s.,;(/-])(\d{1,2})(?=$|[\s.,;)/-])/);
        const num = mRoman ? parseRomanNumeral(mRoman[1]) : (mArabic ? Number(mArabic[1]) : null);
        if (!num) return null;
        return millenniumSpan(num, mod, isBce);
    }

    function parseSingleDateAtom(atom, context = {}) {
        const s = (atom || '').trim();
        if (!s) return null;

        // 1. Рубеж веков: "рубеж XIX-XX", "рубеж XVIII - XIX вв."
        const rubezhMatch = s.match(/рубеж[еа]?\s+([IVX]{1,5}|\d{1,2})\s*(?:в\.?|век[ае]?)?\s*[-и]\s*([IVX]{1,5}|\d{1,2})/i);
        if (rubezhMatch) {
            const c1 = parseRomanNumeral(rubezhMatch[1]) || Number(rubezhMatch[1]);
            const c2 = parseRomanNumeral(rubezhMatch[2]) || Number(rubezhMatch[2]);
            if (c1 >= 1 && c1 <= 21 && c2 >= 1 && c2 <= 21) {
                const boundary = Math.min(c1, c2) * 100;
                const endBoundary = Math.max(c1, c2) > Math.min(c1, c2) + 1
                    ? (Math.max(c1, c2) - 1) * 100 + 10
                    : boundary + 10;
                return { start: boundary - 10, end: endBoundary, precision: 'circa' };
            }
        }

        // 2. Тысячелетие: "II тыс. до н.э.", "конец II тыс. до н.э.", "I тыс. н.э."
        if (/тыс/i.test(s) || context.unit === 'millennium') {
            const ms = parseMillenniumToken(s, context.isBce);
            if (ms) return ms;
        }

        // 3. Десятилетие внутри века: "начало 60-х годов XIX в.", "20-е гг. XIX века"
        const centDecadeMatch = s.match(/(?:^|\s)(\d{2})-[ех](?=$|[\s.,;)/-])\s*(?:гг?\.?|год(?:ов|ы|ах))?\s*([IVX]{1,5}|\d{1,2})\s*(?:в\.?|век)/i);
        if (centDecadeMatch) {
            const dec = Number(centDecadeMatch[1]);
            const cent = parseRomanNumeral(centDecadeMatch[2]) || Number(centDecadeMatch[2]);
            if (dec >= 0 && dec <= 90 && cent >= 1 && cent <= 21) {
                const mod = detectSubCenturyModifier(s.slice(0, centDecadeMatch.index));
                return applyDecadeModifier((cent - 1) * 100 + dec, mod);
            }
        }

        // 4. Четырёхзначное десятилетие: "1850-е", "1850-е гг.", "конец 1780-х гг.", "1840-1850-е гг."
        const decadeRangeMatch = s.match(/(?:^|[\s.,;(/-])(\d{4})\s*-\s*(\d{4})-[ех](?=$|[\s.,;)/-])/i);
        if (decadeRangeMatch) {
            const y1 = Number(decadeRangeMatch[1]);
            const y2 = Number(decadeRangeMatch[2]);
            if (y1 >= 800 && y2 <= 2100) {
                return { start: Math.min(y1, y2), end: Math.max(y1, y2) + 9, precision: 'decade' };
            }
        }
        const decadeMatch = s.match(/(?:^|[\s.,;(/-])(\d{4})-[ех](?=$|[\s.,;)/-])/i);
        if (decadeMatch) {
            const y = Number(decadeMatch[1]);
            if (y >= 800 && y <= 2100) {
                const mod = detectSubCenturyModifier(s.slice(0, decadeMatch.index));
                return applyDecadeModifier(y, mod);
            }
        }

        // 5. Точный год или диапазон точных лет: "1907 г.", "1927-1928 гг.", "1872-74 гг.", "ок. 1890 г."
        const yearRangeMatch = s.match(/\b(\d{4})\s*-\s*(\d{2,4})\b/);
        if (yearRangeMatch) {
            const y1 = Number(yearRangeMatch[1]);
            let y2 = Number(yearRangeMatch[2]);
            if (yearRangeMatch[2].length === 2) {
                y2 = Math.floor(y1 / 100) * 100 + y2;
            }
            if (y1 >= 800 && y1 <= 2100 && y2 >= 800 && y2 <= 2100) {
                const isCirca = /ок\.|около|прибл/i.test(s);
                return {
                    start: Math.min(y1, y2),
                    end: Math.max(y1, y2),
                    precision: isCirca ? 'circa' : (y1 === y2 ? 'exact' : 'range')
                };
            }
        }
        const singleYearMatch = s.match(/\b(1\d{3}|20\d{2}|9\d{2})\b/);
        if (singleYearMatch && !/тыс/i.test(s)) {
            const y = Number(singleYearMatch[1]);
            if (y >= 800 && y <= 2100) {
                if (/ок\.|около|прибл/i.test(s)) {
                    return { start: y - 5, end: y + 5, precision: 'circa' };
                }
                return { start: y, end: y, precision: 'exact' };
            }
        }

        // 6. Век (римский или арабский): "кон. XVIII в.", "I пол. XIX вв.", "вторая половина XIX", "19 в."
        const isBce = /до\s*н\.э\./i.test(s) ? true : (/н\.э\./i.test(s) ? false : Boolean(context.isBce));
        const mod = detectSubCenturyModifier(s);
        const centSearchStr = stripOrdinalModifierPrefix(s);

        const romanMatch = centSearchStr.match(/(?:^|[\s.,;(/-])([IVX]{1,5})(?=$|[\s.,;)/-])/);
        if (romanMatch) {
            const cent = parseRomanNumeral(romanMatch[1]);
            if (cent) {
                return centurySpan(cent, mod, isBce);
            }
        }

        // Арабский век ("18 в.", "19 вв.", или "кон. 18" в контексте диапазона веков)
        const arabicCentMatch = centSearchStr.match(/(?:^|[\s.,;(-])(\d{1,2})\s*(?:в\.?|вв\.?|век)/i) ||
            (context.unit === 'century' ? centSearchStr.match(/(?:^|[\s.,;(-])(\d{1,2})(?=$|[\s.,;)-])/) : null);
        if (arabicCentMatch) {
            const cent = Number(arabicCentMatch[1]);
            if (cent >= 1 && cent <= 21) {
                return centurySpan(cent, mod, isBce);
            }
        }

        // 7. Археологические эпохи без чисел
        const archSpans = [];
        if (/п[ае]леолит/i.test(s)) archSpans.push({ start: -15000, end: -10000, precision: 'millennium' });
        if (/мезолит/i.test(s)) archSpans.push({ start: -10000, end: -6000, precision: 'millennium' });
        if (/неолит/i.test(s)) archSpans.push({ start: -6000, end: -3000, precision: 'millennium' });
        if (/бронз/i.test(s)) archSpans.push({ start: -3000, end: -1000, precision: 'millennium' });
        if (/железн/i.test(s)) archSpans.push({ start: -1000, end: 500, precision: 'millennium' });
        if (archSpans.length > 0) {
            return combineSpans(archSpans);
        }

        return null;
    }

    function parseDateClause(clause) {
        const s = (clause || '').trim();
        if (!s) return null;

        // Спецслучай: "рубеж XVIII - XIX вв. - 1898 г." (рубеж как левая граница диапазона)
        const rubezhRange = s.match(/^(рубеж[еа]?\s+(?:[IVX]{1,5}|\d{1,2})\s*(?:в\.?|век[ае]?)?\s*[-и]\s*(?:[IVX]{1,5}|\d{1,2})\s*(?:вв?\.?|век[а-я]*)?)\s*-\s*(.+)$/i);
        if (rubezhRange) {
            const left = parseSingleDateAtom(rubezhRange[1]);
            const right = parseDateClause(rubezhRange[2]);
            if (left && right) {
                return combineSpans([left, right]);
            }
        }

        // Обычный одиночный "рубеж XIX-XX" (не разбиваем по дефису внутри рубежа)
        if (/^рубеж/i.test(s)) {
            const r = parseSingleDateAtom(s);
            if (r) return r;
        }

        // Спецслучай: "начало и вторая четверть XX в." (два модификатора к одному веку)
        const dualModSameCent = s.match(/^(.+?)\s+и\s+(.+?\s+(?:[IVX]{1,5}|\d{1,2})\s*(?:вв?\.?|век[а-я]*)?)$/i);
        if (dualModSameCent && !/\d{4}/.test(dualModSameCent[1]) && !/[IVX]{1,5}/.test(dualModSameCent[1])) {
            const right = parseSingleDateAtom(dualModSameCent[2]);
            const leftMod = detectSubCenturyModifier(dualModSameCent[1]);
            const centMatch = dualModSameCent[2].match(/([IVX]{1,5}|\d{1,2})\s*(?:вв?\.?|век[а-я]*)?$/i);
            const cent = centMatch ? (parseRomanNumeral(centMatch[1]) || Number(centMatch[1])) : null;
            if (right && leftMod && cent) {
                const left = centurySpan(cent, leftMod, /до\s*н\.э\./i.test(s));
                if (left) return combineSpans([left, right]);
            }
        }

        // Защищаем дефисы внутри порядковых и десятилетий ("1-я", "2-ая", "1850-е", "60-х", топонимов)
        const protectedStr = s
            .replace(/(\d)-(я|ая|ья|й|е|х|го)(?=$|[\s.,;)/-])/gi, '$1__HYPH__$2')
            .replace(/(гаврилов|переславль|романов)-(ям|залесский|борисоглеб)/gi, '$1__HYPH__$2');

        if (protectedStr.includes('-')) {
            const parts = protectedStr
                .split('-')
                .map(p => p.replace(/__HYPH__/g, '-').trim())
                .filter(Boolean);

            if (parts.length === 2) {
                const [leftRaw, rightRaw] = parts;
                // Спецслучай: "1927-1928 гг.", "1872-74 гг.", "1840-1850-е гг." (только когда слева чистый 4-значный год без "г." и без "-е")
                if (/^(?:ок\.?\s*)?\d{4}$/.test(leftRaw) && /^\d{2,4}(?:-[ех])?/.test(rightRaw)) {
                    const whole = parseSingleDateAtom(s);
                    if (whole) return whole;
                }
            }

            if (parts.length >= 2) {
                // Наследуем единицу (тысячелетие / век) и эру (до н.э. / н.э.) справа налево
                const contexts = new Array(parts.length);
                let inheritedUnit = null;
                let inheritedBce = false;

                for (let i = parts.length - 1; i >= 0; i--) {
                    const p = parts[i];
                    const hasMill = /тыс/i.test(p);
                    const hasCent = /(?:вв?\.?|век)/i.test(p);
                    const hasExplicitBce = /до\s*н\.э\./i.test(p);
                    const hasExplicitAd = !hasExplicitBce && /н\.э\./i.test(p);

                    if (hasMill) inheritedUnit = 'millennium';
                    else if (hasCent) inheritedUnit = 'century';

                    if (hasExplicitBce) inheritedBce = true;
                    else if (hasExplicitAd) inheritedBce = false;

                    contexts[i] = {
                        unit: hasMill ? 'millennium' : (hasCent ? 'century' : inheritedUnit),
                        isBce: hasExplicitBce ? true : (hasExplicitAd ? false : inheritedBce)
                    };
                }

                const parsedSpans = [];
                for (let i = 0; i < parts.length; i++) {
                    const sp = parseSingleDateAtom(parts[i], contexts[i]);
                    if (sp) parsedSpans.push(sp);
                }

                if (parsedSpans.length >= 2) {
                    const combined = combineSpans(parsedSpans);
                    if (parsedSpans.every(sp => sp.precision === 'century')) {
                        combined.precision = 'century';
                    } else if (parsedSpans.every(sp => sp.precision === 'millennium')) {
                        combined.precision = 'millennium';
                    }
                    return combined;
                }
            }
        }

        // Обычный одиночный атом (или несколько частей с "и" вроде "эпохи палеолита и мезолита")
        return parseSingleDateAtom(s);
    }

    /**
     * Чистый парсер нормализации датировок ОКН.
     * Возвращает { start, end, precision, raw } с сохранением исходной строки.
     */
    function parseOknDateRange(raw) {
        const rawStr = raw == null ? '' : String(raw);
        const normalized = normalizeDateText(rawStr);
        if (!normalized) {
            return { start: null, end: null, precision: 'unknown', raw: rawStr };
        }

        // Разбиваем по запятым, точкам с запятой, скобкам и стыкам вроде "гг. 1862 г.", "XIX в. 1907 г.", "XVIII вв. первая половина XIX в."
        const prepared = normalized.replace(
            /(?<![а-яёa-z])(гг?\.|год[аы]?|вв?\.|век[аеу]?)\s+(?=(?:\d{4}\b|нач|кон|сер|перв|втор|трет|четв|посл|рубеж|около|ок\.|[1-4](?:-?(?:ая|ья|я|а)|\s+(?:пол|четв|трет))))/gi,
            '$1; '
        );
        const clauses = prepared
            .split(/[,;()]+/)
            .map(c => c.trim())
            .filter(Boolean);

        const spans = [];
        for (const clause of clauses) {
            const parsed = parseDateClause(clause);
            if (parsed) spans.push(parsed);
        }

        // Фолбэк: пробуем всю строку целиком, если разбиение не дало результата
        if (spans.length === 0) {
            const whole = parseDateClause(normalized);
            if (whole) spans.push(whole);
        }

        const combined = combineSpans(spans);
        if (!combined) {
            return { start: null, end: null, precision: 'unknown', raw: rawStr };
        }

        return {
            start: combined.start,
            end: combined.end,
            precision: combined.precision,
            raw: rawStr
        };
    }

    function formatYearLabel(year) {
        if (!Number.isFinite(year)) return '';
        if (year < 0) return `${Math.abs(year)} до н.э.`;
        return String(year);
    }

    function formatOknDateRange(range) {
        if (!range || !Number.isFinite(range.start) || !Number.isFinite(range.end)) {
            return 'Не датировано';
        }
        const { start, end, precision } = range;
        if (start === end) {
            return start < 0 ? `${Math.abs(start)} г. до н.э.` : `${start} г.`;
        }
        let text;
        if (start < 0 && end < 0) {
            text = `${Math.abs(start)}–${Math.abs(end)} гг. до н.э.`;
        } else if (start < 0 && end > 0) {
            text = `${Math.abs(start)} до н.э. – ${end} н.э.`;
        } else {
            text = `${start}–${end} гг.`;
        }
        if (precision === 'circa') return `${text} (прибл.)`;
        return text;
    }

    // Проверка пересечения диапазона датировки объекта с фильтром [fromYear, toYear]
    function doesDateRangeOverlap(dateRange, fromYear, toYear) {
        const hasFrom = Number.isFinite(fromYear);
        const hasTo = Number.isFinite(toYear);
        if (!hasFrom && !hasTo) return true;
        if (!dateRange || !Number.isFinite(dateRange.start) || !Number.isFinite(dateRange.end)) {
            return false;
        }
        const minY = hasFrom ? fromYear : -Infinity;
        const maxY = hasTo ? toYear : Infinity;
        return dateRange.end >= minY && dateRange.start <= maxY;
    }

    // Хронологические интервалы для гистограммы таймлайна (с реальным перекрытием диапазонов)
    const OKN_TIMELINE_BUCKETS = [
        { id: 'ancient', label: 'До н.э.', shortLabel: 'До н.э.', start: -15000, end: 0 },
        { id: 'early', label: 'I–X вв.', shortLabel: 'I–X', start: 1, end: 1000 },
        { id: 'rus', label: 'XI–XV вв.', shortLabel: 'XI–XV', start: 1001, end: 1500 },
        { id: 'c16', label: 'XVI в.', shortLabel: 'XVI', start: 1501, end: 1600 },
        { id: '1600', label: '1601–1650', shortLabel: '1601', start: 1601, end: 1650 },
        { id: '1650', label: '1651–1700', shortLabel: '1651', start: 1651, end: 1700 },
        { id: '1700', label: '1701–1750', shortLabel: '1701', start: 1701, end: 1750 },
        { id: '1750', label: '1751–1800', shortLabel: '1751', start: 1751, end: 1800 },
        { id: '1800', label: '1801–1825', shortLabel: '1801', start: 1801, end: 1825 },
        { id: '1825', label: '1826–1850', shortLabel: '1826', start: 1826, end: 1850 },
        { id: '1850', label: '1851–1875', shortLabel: '1851', start: 1851, end: 1875 },
        { id: '1875', label: '1876–1900', shortLabel: '1876', start: 1876, end: 1900 },
        { id: '1900', label: '1901–1925', shortLabel: '1901', start: 1901, end: 1925 },
        { id: '1925', label: '1926–1950', shortLabel: '1926', start: 1926, end: 1950 },
        { id: '1950', label: '1951–2025', shortLabel: '1951+', start: 1951, end: 2025 }
    ];

    // Нелинейная шкала ползунка таймлайна, синхронизированная с 15 столбцами гистограммы (по 5 шагов на столбец)
    const OKN_TIMELINE_STOPS = [
        -15000, -10000, -6000, -3000, -1000,
        0, 250, 500, 750, 900,
        1000, 1100, 1200, 1300, 1400,
        1500, 1520, 1540, 1560, 1580,
        1600, 1610, 1620, 1630, 1640,
        1650, 1660, 1670, 1680, 1690,
        1700, 1710, 1720, 1730, 1740,
        1750, 1760, 1770, 1780, 1790,
        1800, 1805, 1810, 1815, 1820,
        1825, 1830, 1835, 1840, 1845,
        1850, 1855, 1860, 1865, 1870,
        1875, 1880, 1885, 1890, 1895,
        1900, 1905, 1910, 1915, 1920,
        1925, 1930, 1935, 1940, 1945,
        1950, 1965, 1980, 1995, 2010, 2025
    ];

    function yearToTimelineStopIndex(year) {
        if (!Number.isFinite(year)) return 0;
        if (year <= OKN_TIMELINE_STOPS[0]) return 0;
        const last = OKN_TIMELINE_STOPS.length - 1;
        if (year >= OKN_TIMELINE_STOPS[last]) return last;
        let bestIdx = 0;
        let bestDiff = Infinity;
        for (let i = 0; i <= last; i++) {
            const diff = Math.abs(OKN_TIMELINE_STOPS[i] - year);
            if (diff < bestDiff) {
                bestDiff = diff;
                bestIdx = i;
            }
        }
        return bestIdx;
    }

    function computeOknTimelineHistogram(records, buckets = OKN_TIMELINE_BUCKETS) {
        let datedCount = 0;
        let undatedCount = 0;
        const counts = buckets.map(() => 0);

        for (const r of records) {
            const dr = r.dateRange;
            if (!dr || !Number.isFinite(dr.start) || !Number.isFinite(dr.end)) {
                undatedCount++;
                continue;
            }
            datedCount++;
            for (let i = 0; i < buckets.length; i++) {
                if (dr.end >= buckets[i].start && dr.start <= buckets[i].end) {
                    counts[i]++;
                }
            }
        }

        return {
            datedCount,
            undatedCount,
            buckets: buckets.map((b, i) => ({
                ...b,
                count: counts[i]
            }))
        };
    }

    // Классификация исторической эпохи по полю "дата создания" (сохранена для совместимости)
    function classifyOknEra(dateStr, typologies) {
        const s = (dateStr || '').trim().toLowerCase();
        const isArch = Array.isArray(typologies) && typologies.some(t => /археолог/i.test(t));
        if (!s) {
            return isArch ? 'Древность и археология' : 'Не датировано';
        }
        if (/до\s*н\.?\s*э|тыс\.|мезолит|неолит|палеолит|пелеолит|бронз|железн/i.test(s)) {
            return 'Древность и археология';
        }
        if (/\b(ix|x|xi|xii|xiii|xiv|xv|xvi)\b|\b(10|11|12|13|14|15|16)\s*в/i.test(s) && !/\b(xvii|xviii|xix|xx)\b/i.test(s)) {
            return 'Древняя Русь (X–XVI вв.)';
        }
        if (/\bxvii\b|\b17\s*в|16[0-9]{2}/i.test(s)) {
            return 'XVII век';
        }
        if (/\bxviii\b|\b18\s*в|17[0-9]{2}/i.test(s)) {
            return 'XVIII век';
        }
        if (/\bxix\b|\b19\s*в|18[0-9]{2}/i.test(s)) {
            return 'XIX век';
        }
        if (/\b(xx|хх)\b|\b20\s*в|19[0-9]{2}|20[0-2][0-9]/i.test(s)) {
            return 'XX век';
        }
        if (isArch) {
            return 'Древность и археология';
        }
        return 'Не датировано';
    }

    const ERA_YEAR_RANGES = {
        'Древность и археология': [-15000, 999],
        'Древняя Русь (X–XVI вв.)': [901, 1600],
        'XVII век': [1601, 1700],
        'XVIII век': [1701, 1800],
        'XIX век': [1801, 1900],
        'XX век': [1901, 2025]
    };

    function normalizeYesNo(val) {
        return typeof val === 'string' && val.trim().toLowerCase() === 'да';
    }

    // Нормализация одной записи из okn_list.json
    function normalizeOknRecord(raw, index) {
        const name = (raw['Объект'] || 'Объект без названия').trim();
        const regNumber = (raw['Номер в реестре'] || '').trim();
        const accountNumber = (raw['учетный номер'] || '').trim();
        const address = (raw['Полный адрес'] || '').trim();
        const category = (raw['Категория историко-культурного значения'] || 'Не указана').trim();
        const objectType = (raw['Вид объекта'] || 'Памятник').trim();
        const ensemble = (raw['Принадлежность к ансамблю'] || '').trim();
        const typologies = parseOknTypologies(raw['Id-общая видовая принадлежность']);
        const primaryTypology = typologies[0] || 'Не указана';
        const coords = parseOknCoordinates(raw['На карте']);
        const creationDate = (raw['дата создания'] || '').trim();
        const dateRange = parseOknDateRange(creationDate);
        const description = (raw['описание предмета охраны'] || '').trim();
        const municipality = extractOknMunicipality(address, name);
        const era = classifyOknEra(creationDate, typologies);
        const isUnesco = normalizeYesNo(raw['Принадлежность к Юнеско']);
        const isValuable = normalizeYesNo(raw['Особо ценный объект']);
        const isWwii = normalizeYesNo(raw['Принадлежность к ВОВ']);
        const documents = parseOknDocuments(raw['наименование документа']);

        const searchText = [
            name,
            address,
            regNumber,
            accountNumber,
            creationDate,
            municipality,
            category,
            objectType,
            ensemble,
            typologies.join(' ')
        ]
            .join(' ')
            .toLowerCase()
            .replace(/ё/g, 'е');

        return {
            id: index,
            uid: regNumber ? `${regNumber}-${index}` : `okn-${index}`,
            index,
            name,
            regNumber,
            accountNumber,
            address,
            municipality,
            category,
            objectType,
            ensemble,
            typologies,
            primaryTypology,
            era,
            date: creationDate,
            creationDate,
            dateRange,
            protectionSubject: description,
            description,
            coords,
            hasCoords: coords !== null,
            isUnesco,
            isValuable,
            isWwii,
            documents,
            searchText
        };
    }

    // Фильтрация записей ОКН (включая фильтрацию по диапазону лет с честным пересечением)
    function filterOknRecords(records, filters = {}) {
        const query = (filters.search || '')
            .trim()
            .toLowerCase()
            .replace(/ё/g, 'е');
        const category = filters.category || 'all';
        const objectType = filters.objectType || 'all';
        const typology = filters.typology || 'all';
        const municipality = filters.municipality || 'all';
        const era = filters.era || 'all';
        const yearFrom = filters.yearFrom != null && filters.yearFrom !== '' ? Number(filters.yearFrom) : null;
        const yearTo = filters.yearTo != null && filters.yearTo !== '' ? Number(filters.yearTo) : null;
        const hasYearRange = Number.isFinite(yearFrom) || Number.isFinite(yearTo);
        const onlyWithCoords = Boolean(filters.onlyWithCoords);
        const onlyUnesco = Boolean(filters.onlyUnesco);
        const onlyWwii = Boolean(filters.onlyWwii);

        return records.filter(rec => {
            if (onlyWithCoords && !rec.hasCoords) return false;
            if (onlyUnesco && !rec.isUnesco) return false;
            if (onlyWwii && !rec.isWwii) return false;
            if (category !== 'all' && rec.category !== category) return false;
            if (objectType !== 'all' && rec.objectType !== objectType) return false;
            if (typology !== 'all' && !rec.typologies.includes(typology)) return false;
            if (municipality !== 'all' && rec.municipality !== municipality) return false;
            if (era !== 'all') {
                const eraSpan = ERA_YEAR_RANGES[era];
                if (eraSpan && rec.dateRange && Number.isFinite(rec.dateRange.start)) {
                    if (!doesDateRangeOverlap(rec.dateRange, eraSpan[0], eraSpan[1])) return false;
                } else if (rec.era !== era) {
                    return false;
                }
            }
            if (hasYearRange) {
                const dr = rec.dateRange || parseOknDateRange(rec.date || rec.creationDate);
                if (!doesDateRangeOverlap(dr, yearFrom, yearTo)) return false;
            }
            if (query) {
                if (rec.searchText.includes(query)) return true;
                if (rec.description && rec.description.toLowerCase().replace(/ё/g, 'е').includes(query)) {
                    return true;
                }
                return false;
            }
            return true;
        });
    }

    // Сортировка записей ОКН
    function sortOknRecords(records, sortBy = 'default') {
        const copy = [...records];
        if (sortBy === 'name-asc' || sortBy === 'name_asc') {
            copy.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
        } else if (sortBy === 'name-desc' || sortBy === 'name_desc') {
            copy.sort((a, b) => b.name.localeCompare(a.name, 'ru'));
        } else if (sortBy === 'year-asc') {
            copy.sort((a, b) => {
                const ay = a.dateRange && Number.isFinite(a.dateRange.start) ? a.dateRange.start : Infinity;
                const by = b.dateRange && Number.isFinite(b.dateRange.start) ? b.dateRange.start : Infinity;
                return ay - by || a.name.localeCompare(b.name, 'ru');
            });
        } else if (sortBy === 'year-desc') {
            copy.sort((a, b) => {
                const ay = a.dateRange && Number.isFinite(a.dateRange.end) ? a.dateRange.end : -Infinity;
                const by = b.dateRange && Number.isFinite(b.dateRange.end) ? b.dateRange.end : -Infinity;
                return by - ay || a.name.localeCompare(b.name, 'ru');
            });
        } else if (sortBy === 'category') {
            const rank = {
                'Федерального значения': 1,
                'Регионального значения': 2,
                'Местного (муниципального) значения': 3
            };
            copy.sort((a, b) => (rank[a.category] || 9) - (rank[b.category] || 9) || a.name.localeCompare(b.name, 'ru'));
        } else if (sortBy === 'municipality') {
            copy.sort((a, b) => a.municipality.localeCompare(b.municipality, 'ru') || a.name.localeCompare(b.name, 'ru'));
        } else if (sortBy === 'reg_number') {
            copy.sort((a, b) => (a.regNumber || 'Я').localeCompare(b.regNumber || 'Я', 'ru'));
        } else {
            // default: сначала на карте и особо ценные/ЮНЕСКО, затем по названию
            copy.sort((a, b) =>
                Number(b.hasCoords) - Number(a.hasCoords) ||
                Number(b.isUnesco) - Number(a.isUnesco) ||
                a.name.localeCompare(b.name, 'ru')
            );
        }
        return copy;
    }

    function toSortedArray(countsObj) {
        return Object.entries(countsObj)
            .map(([label, count]) => ({ label, count }))
            .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ru'));
    }

    // Расчёт статистики и распределений для дашборда
    function computeOknDashboardStats(records) {
        const byCategoryMap = {};
        const byTypeMap = {};
        const byTypologyMap = {};
        const byMunicipalityMap = {};
        const byEraMap = {};

        let withCoords = 0;
        let withoutCoords = 0;
        let federal = 0;
        let regional = 0;
        let local = 0;
        let unesco = 0;
        let wwii = 0;

        for (const r of records) {
            if (r.hasCoords) withCoords++;
            else withoutCoords++;

            if (r.category === 'Федерального значения') federal++;
            else if (r.category === 'Регионального значения') regional++;
            else if (r.category === 'Местного (муниципального) значения') local++;

            if (r.isUnesco) unesco++;
            if (r.isWwii) wwii++;

            byCategoryMap[r.category] = (byCategoryMap[r.category] || 0) + 1;
            byTypeMap[r.objectType] = (byTypeMap[r.objectType] || 0) + 1;
            byMunicipalityMap[r.municipality] = (byMunicipalityMap[r.municipality] || 0) + 1;
            byEraMap[r.era] = (byEraMap[r.era] || 0) + 1;

            for (const t of r.typologies) {
                byTypologyMap[t] = (byTypologyMap[t] || 0) + 1;
            }
        }

        const byCategory = toSortedArray(byCategoryMap);
        const byType = toSortedArray(byTypeMap);
        const byTypology = toSortedArray(byTypologyMap);
        const byMunicipality = toSortedArray(byMunicipalityMap);
        const byEra = toSortedArray(byEraMap);

        return {
            total: records.length,
            withCoords,
            withoutCoords,
            federal,
            regional,
            local,
            unesco,
            wwii,
            byCategory,
            byType,
            byObjectType: byType,
            byTypology,
            byMunicipality,
            byEra
        };
    }

    function getOknChunkId(recordId, chunkSize = 100) {
        const size = Math.max(1, Number(chunkSize) || 100);
        return String(Math.floor(Number(recordId) / size)).padStart(2, '0');
    }

    // Построение компактного преднормализованного индекса и чанков полных паспортов
    function buildOknIndexAndChunks(rawRecords, chunkSize = 100) {
        const size = Math.max(1, Number(chunkSize) || 100);
        const dicts = {
            categories: [],
            objectTypes: [],
            municipalities: [],
            eras: [],
            typologies: [],
            precisions: []
        };

        const indexOfOrPush = (arr, val) => {
            let idx = arr.indexOf(val);
            if (idx === -1) {
                idx = arr.length;
                arr.push(val);
            }
            return idx;
        };

        const records = [];
        const chunks = {};

        for (let i = 0; i < rawRecords.length; i++) {
            const norm = normalizeOknRecord(rawRecords[i], i);
            const flags =
                (norm.isUnesco ? 1 : 0) |
                (norm.isValuable ? 2 : 0) |
                (norm.isWwii ? 4 : 0);
            const dr = norm.dateRange;
            const compactDateRange = dr && Number.isFinite(dr.start) && Number.isFinite(dr.end)
                ? [dr.start, dr.end, indexOfOrPush(dicts.precisions, dr.precision || 'circa')]
                : null;

            records.push([
                norm.id,
                norm.name,
                norm.regNumber,
                norm.accountNumber,
                norm.address,
                indexOfOrPush(dicts.municipalities, norm.municipality),
                indexOfOrPush(dicts.categories, norm.category),
                indexOfOrPush(dicts.objectTypes, norm.objectType),
                norm.ensemble,
                norm.typologies.map(t => indexOfOrPush(dicts.typologies, t)),
                indexOfOrPush(dicts.eras, norm.era),
                norm.date,
                norm.coords ? [Number(norm.coords.lat.toFixed(6)), Number(norm.coords.lng.toFixed(6))] : null,
                flags,
                norm.documents.length,
                compactDateRange
            ]);

            if (norm.protectionSubject || norm.documents.length > 0) {
                const chunkKey = getOknChunkId(norm.id, size);
                if (!chunks[chunkKey]) chunks[chunkKey] = {};
                chunks[chunkKey][norm.id] = {
                    ps: norm.protectionSubject || '',
                    docs: norm.documents.map(doc => ({
                        n: doc.name || 'Документ',
                        num: doc.number || '',
                        d: doc.date || '',
                        u: sanitizeDocumentUrl(doc.url)
                    }))
                };
            }
        }

        return {
            indexPayload: {
                version: 2,
                chunkSize: size,
                total: records.length,
                dicts,
                records
            },
            chunks
        };
    }

    // Быстрая гидрация компактного преднормализованного индекса без парсинга/регэкспов
    function hydrateOknIndex(indexPayload) {
        if (!indexPayload || !Array.isArray(indexPayload.records) || !indexPayload.dicts) {
            return [];
        }
        const { dicts, records, chunkSize = 100 } = indexPayload;
        const categories = dicts.categories || [];
        const objectTypes = dicts.objectTypes || [];
        const municipalities = dicts.municipalities || [];
        const eras = dicts.eras || [];
        const typologiesDict = dicts.typologies || [];
        const precisionsDict = dicts.precisions || [];

        return records.map((row) => {
            const id = row[0];
            const name = row[1] || 'Объект без названия';
            const regNumber = row[2] || '';
            const accountNumber = row[3] || '';
            const address = row[4] || '';
            const municipality = municipalities[row[5]] || 'Прочие территории области';
            const category = categories[row[6]] || 'Не указана';
            const objectType = objectTypes[row[7]] || 'Памятник';
            const ensemble = row[8] || '';
            const typologies = Array.isArray(row[9]) && row[9].length > 0
                ? row[9].map(idx => typologiesDict[idx] || 'Не указана')
                : ['Не указана'];
            const primaryTypology = typologies[0] || 'Не указана';
            const era = eras[row[10]] || 'Не датировано';
            const creationDate = row[11] || '';
            const rawCoords = row[12];
            const coords = Array.isArray(rawCoords) && rawCoords.length >= 2
                ? { lat: rawCoords[0], lng: rawCoords[1] }
                : null;
            const flags = Number(row[13]) || 0;
            const docCount = Number(row[14]) || 0;

            let dateRange;
            if (row.length >= 16) {
                const rawRange = row[15];
                if (Array.isArray(rawRange) && rawRange.length >= 2 && Number.isFinite(rawRange[0]) && Number.isFinite(rawRange[1])) {
                    dateRange = {
                        start: rawRange[0],
                        end: rawRange[1],
                        precision: precisionsDict[rawRange[2]] || 'circa',
                        raw: creationDate
                    };
                } else {
                    dateRange = { start: null, end: null, precision: 'unknown', raw: creationDate };
                }
            } else {
                dateRange = parseOknDateRange(creationDate);
            }

            const searchText = (
                name + ' ' + address + ' ' + regNumber + ' ' + accountNumber + ' ' +
                creationDate + ' ' + municipality + ' ' + category + ' ' + objectType + ' ' +
                ensemble + ' ' + typologies.join(' ')
            ).toLowerCase().replace(/ё/g, 'е');

            return {
                id,
                uid: regNumber ? `${regNumber}-${id}` : `okn-${id}`,
                index: id,
                name,
                regNumber,
                accountNumber,
                address,
                municipality,
                category,
                objectType,
                ensemble,
                typologies,
                primaryTypology,
                era,
                date: creationDate,
                creationDate,
                dateRange,
                protectionSubject: '',
                description: '',
                coords,
                hasCoords: coords !== null,
                isUnesco: Boolean(flags & 1),
                isValuable: Boolean(flags & 2),
                isWwii: Boolean(flags & 4),
                documents: [],
                docCount,
                chunkId: getOknChunkId(id, chunkSize),
                detailsLoaded: false,
                searchText
            };
        });
    }

    // Применение подгруженных полных деталей к записи
    function applyOknRecordDetails(record, rawDetail) {
        if (!record) return record;
        const detail = rawDetail || {};
        const protectionSubject = typeof detail.ps === 'string'
            ? detail.ps
            : (typeof detail.protectionSubject === 'string' ? detail.protectionSubject : '');
        const rawDocs = Array.isArray(detail.docs)
            ? detail.docs
            : (Array.isArray(detail.documents) ? detail.documents : []);

        record.protectionSubject = protectionSubject;
        record.description = protectionSubject;
        record.documents = rawDocs.map(doc => ({
            name: doc.n || doc.name || 'Документ',
            number: doc.num || doc.number || '',
            date: doc.d || doc.date || '',
            url: sanitizeDocumentUrl(doc.u || doc.url || '')
        }));
        record.detailsLoaded = true;
        return record;
    }

    const api = {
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
        getOknChunkId,
        buildOknIndexAndChunks,
        hydrateOknIndex,
        applyOknRecordDetails,
        filterOknRecords,
        sortOknRecords,
        computeOknDashboardStats
    };

    global.OknLogic = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
