// 更好的天气 · 岛仔状态页插件
// 数据源（全部免费、无需注册）：
//   中国气象局 weather.cma.cn（实时 + 7 天 + 站点信息）
//   中国天气网 weather.com.cn（7 天预报，作国内备份）
//   Open-Meteo api.open-meteo.com（逐小时、降水概率、日出日落，作第三方备份）
// 平台限制：一个插件最多声明 3 个数据源、4 个域名，因此不再额外接入
// 彩云（需自备 Token）、wttr.in、7Timer 等接口。
// refresh 每次从头运行，需要记住的内容（单位、上一份有效数据）放在返回的 storage 里。
const REFRESH_SECONDS = 600;
const STALE_MS = 3 * 3600 * 1000;
const ACCENT = "#4C9BE8";
const WEEK = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const PROVIDER_LABEL = { auto: "多源", cma: "中国气象局", cn: "中国天气网", open: "Open-Meteo" };
const KIND_TEXT = {
    clear: "晴", partly: "多云", cloudy: "多云", overcast: "阴",
    rain: "雨", heavyRain: "大雨", shower: "阵雨", thunder: "雷阵雨",
    snow: "雪", heavySnow: "大雪", sleet: "雨夹雪", fog: "雾",
    haze: "霾", dust: "沙尘", wind: "大风", unknown: "多云"
};
const CMA_TEXT = {
    0: "晴", 1: "多云", 2: "阴", 3: "阵雨", 4: "雷阵雨", 5: "雷阵雨伴冰雹",
    6: "雨夹雪", 7: "小雨", 8: "中雨", 9: "大雨", 10: "暴雨", 11: "大暴雨",
    12: "特大暴雨", 13: "阵雪", 14: "小雪", 15: "中雪", 16: "大雪", 17: "暴雪",
    18: "雾", 19: "冻雨", 20: "沙尘暴", 21: "小到中雨", 22: "中到大雨",
    23: "大到暴雨", 24: "暴雨到大暴雨", 25: "大暴雨到特大暴雨", 26: "小到中雪",
    27: "中到大雪", 28: "大到暴雪", 29: "浮尘", 30: "扬沙", 31: "强沙尘暴",
    32: "浓雾", 49: "强霾", 53: "霾", 54: "中度霾", 55: "重度霾", 56: "严重霾",
    57: "大雾", 58: "特强浓雾"
};

function num(value) {
    const n = typeof value === "number" ? value : parseFloat(value);
    return Number.isFinite(n) ? n : null;
}
function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}
function pad2(value) {
    return String(value).padStart(2, "0");
}
function clip(text, max) {
    const value = String(text == null ? "" : text);
    const chars = Array.from(value);
    return chars.length > max ? chars.slice(0, Math.max(1, max - 1)).join("") + "…" : value;
}
function parseJson(text) {
    if (typeof text !== "string" || !text) return null;
    try {
        const value = JSON.parse(text);
        return value && typeof value === "object" ? value : null;
    } catch {
        return null;
    }
}
function srcText(sources, key) {
    const source = sources ? sources[key] : null;
    return source && typeof source.text === "string" ? source.text : "";
}
function dateKeyOf(value) {
    const text = String(value == null ? "" : value);
    let match = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/.exec(text);
    if (!match) match = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
    if (!match) return "";
    return match[1] + "-" + pad2(match[2]) + "-" + pad2(match[3]);
}
function localDateKey(ms, offsetMinutes) {
    const d = new Date(ms + offsetMinutes * 60000);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
}
function localHour(ms, offsetMinutes) {
    return new Date(ms + offsetMinutes * 60000).getUTCHours();
}
function localClock(ms, offsetMinutes) {
    const d = new Date(ms + offsetMinutes * 60000);
    return pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes());
}
function parseLocalDateTime(value, offsetMinutes) {
    const match = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})[ T]+(\d{1,2}):(\d{2})/.exec(String(value == null ? "" : value));
    if (!match) return null;
    return Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]) - offsetMinutes * 60000;
}
function isoLocalEpoch(value, offsetMinutes) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(value == null ? "" : value));
    if (!match) return null;
    return Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]) - offsetMinutes * 60000;
}
function addDaysKey(key, days) {
    const base = Date.parse(key + "T00:00:00Z");
    if (!Number.isFinite(base)) return key;
    const d = new Date(base + days * 86400000);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
}
function dayLabel(key, todayKey) {
    const t = Date.parse(key + "T00:00:00Z");
    const t0 = Date.parse(todayKey + "T00:00:00Z");
    if (!Number.isFinite(t) || !Number.isFinite(t0)) return key.slice(5);
    const diff = Math.round((t - t0) / 86400000);
    if (diff === 0) return "今天";
    if (diff === 1) return "明天";
    if (diff === 2) return "后天";
    return WEEK[new Date(t).getUTCDay()];
}
function shortDate(key) {
    return key ? key.slice(5).replace("-", "/") : "";
}
function fmtTemp(value, unit) {
    const n = num(value);
    if (n === null) return "—";
    const v = unit === "f" ? n * 9 / 5 + 32 : n;
    return String(Math.round(v));
}
function tempText(value, unit) {
    return fmtTemp(value, unit) + "°";
}
function iconFor(kind, isDay) {
    switch (kind) {
        case "clear": return isDay === false ? "moon" : "sun";
        case "partly": return isDay === false ? "cloud-moon" : "cloud-sun";
        case "overcast":
        case "cloudy": return "cloud";
        case "rain":
        case "heavyRain":
        case "shower": return "cloud-rain";
        case "thunder": return "cloud-lightning";
        case "snow":
        case "heavySnow": return "cloud-snow";
        case "sleet": return "sleet";
        case "fog": return "fog";
        case "haze": return "haze";
        case "dust": return "dust";
        case "wind": return "wind";
        default: return "cloud";
    }
}
// 画布没有可用的图标名（内置图标名走封闭白名单），因此天气图形全部用
// circle / line / arc / rect 这些基础图元在 24×24 网格里画出来。
function glyphNodes(kind, isDay, box, color) {
    const [bx, by, bw, bh] = box;
    const nodes = [];
    const s = bw / 24;
    const px = (u) => bx + u * s;
    const py = (v) => by + v * s;
    const circle = (u, v, r) => nodes.push({ circle: [px(u), py(v), r * s], fill: color });
    const bar = (u, v, w, h, rad) => nodes.push({ rect: [px(u), py(v), w * s, h * s], r: (rad || 0) * s, fill: color });
    const line = (x1, y1, x2, y2, wid) => nodes.push({ line: [px(x1), py(y1), px(x2), py(y2)], stroke: color, width: (wid || 1.7) * s, cap: "round" });
    const arc = (u, v, r, a1, a2, wid) => nodes.push({ arc: [[px(u), py(v)], r * s, a1, a2], stroke: color, width: (wid || 1.7) * s, cap: "round" });

    const sun = (u, v, r, rays) => {
        circle(u, v, r);
        if (rays) {
            for (let i = 0; i < 8; i++) {
                const a = (i * Math.PI) / 4;
                line(u + Math.cos(a) * (r + 2), v + Math.sin(a) * (r + 2), u + Math.cos(a) * (r + 4.4), v + Math.sin(a) * (r + 4.4), 1.6);
            }
        }
    };
    const moon = (u, v, r) => {
        circle(u, v, r);
        circle(5.2, 5.4, 0.85);
        circle(19.2, 6.6, 0.7);
        circle(17.4, 17.6, 0.6);
    };
    const cloud = (dy) => {
        circle(8.8, 13.4 + dy, 3.4);
        circle(12.6, 11.4 + dy, 4.4);
        circle(16.2, 13.4 + dy, 3.1);
        nodes.push({ rect: [px(4.9), py(13.4 + dy), 11.6 * s, 5.2 * s], r: 2.6 * s, fill: color });
    };
    const rainLines = (count, dy) => {
        const xs = [8, 12, 16, 20];
        for (let i = 0; i < count; i++) line(xs[i], 19 + dy, xs[i] - 1.6, 22.4 + dy, 1.7);
    };
    const snowDots = (count, dy) => {
        const xs = [8.4, 12.4, 16.4];
        for (let i = 0; i < count; i++) circle(xs[i], 20.4 + dy, 1.15);
    };

    switch (kind) {
        case "clear":
            if (isDay === false) moon(12, 11.6, 5.2);
            else sun(12, 12, 5, true);
            break;
        case "partly":
            if (isDay === false) { moon(14.6, 9.4, 3.9); cloud(3.2); }
            else { sun(9, 9, 3.4, false); line(9, 2.2, 9, 3.8, 1.5); line(2.2, 9, 3.8, 9, 1.5); line(4.1, 4.1, 5.2, 5.2, 1.5); line(13.9, 4.1, 12.8, 5.2, 1.5); cloud(3.4); }
            break;
        case "cloudy":
        case "overcast":
            cloud(1.2);
            bar(6.4, 17.6, 11.2, 2.2, 1.1);
            break;
        case "shower":
            cloud(1.4);
            rainLines(2, 1.6);
            break;
        case "rain":
            cloud(1.2);
            rainLines(3, 1.4);
            break;
        case "heavyRain":
            cloud(1.2);
            rainLines(4, 1.4);
            break;
        case "thunder":
            cloud(1.2);
            line(13.4, 18.2, 10.2, 22.4, 1.8);
            line(10.2, 22.4, 13.2, 22.4, 1.8);
            line(13.2, 22.4, 11.4, 25.4, 1.8);
            break;
        case "snow":
        case "heavySnow":
            cloud(1.2);
            snowDots(kind === "heavySnow" ? 3 : 2, 1.6);
            break;
        case "sleet":
            cloud(1.2);
            line(9, 19.4, 7.8, 22.4, 1.7);
            circle(12.6, 20.8, 1.15);
            circle(16.2, 20.8, 1.15);
            break;
        case "fog":
            bar(5.6, 11.2, 13.4, 2.4, 1.2);
            bar(4.4, 15.6, 15.8, 2.4, 1.2);
            bar(6.2, 20, 11.8, 2.4, 1.2);
            break;
        case "haze":
            bar(5.4, 10, 13.6, 2, 1);
            bar(5.4, 14.2, 13.6, 2, 1);
            bar(5.4, 18.4, 13.6, 2, 1);
            break;
        case "dust":
            bar(5, 10.4, 14.4, 1.8, 0.9);
            bar(5, 14.6, 14.4, 1.8, 0.9);
            circle(8.6, 19.4, 1.05);
            circle(13, 20.6, 0.95);
            circle(16.6, 18.8, 0.85);
            break;
        case "wind":
            arc(12.4, 8.6, 3.6, -40, 150, 1.9);
            arc(12.4, 15, 4, -30, 160, 1.9);
            bar(4.4, 20.4, 9.4, 2, 1);
            break;
        default:
            cloud(1.2);
            break;
    }
    return nodes;
}

function cmaCondition(code, text, isDay) {
    const c = num(code);
    let kind = "unknown";
    if (c === 0) kind = "clear";
    else if (c === 1) kind = "partly";
    else if (c === 2) kind = "overcast";
    else if (c === 3) kind = "shower";
    else if (c === 4 || c === 5) kind = "thunder";
    else if (c === 6 || c === 19) kind = "sleet";
    else if (c >= 7 && c <= 12) kind = c >= 9 ? "heavyRain" : "rain";
    else if (c === 13 || c === 14 || c === 15) kind = "snow";
    else if (c === 16 || c === 17) kind = "heavySnow";
    else if (c === 18 || c === 32 || c === 57 || c === 58) kind = "fog";
    else if (c === 20 || c === 29 || c === 30 || c === 31) kind = "dust";
    else if (c === 49 || (c >= 53 && c <= 56)) kind = "haze";
    else if (c >= 21 && c <= 25) kind = c >= 23 ? "heavyRain" : "rain";
    else if (c >= 26 && c <= 28) kind = c >= 28 ? "heavySnow" : "snow";
    const label = (typeof text === "string" && text.trim()) || CMA_TEXT[c] || "";
    return { kind, text: label || KIND_TEXT[kind], icon: iconFor(kind, isDay) };
}
function wmoCondition(code, isDay) {
    const c = num(code);
    let kind = "unknown";
    if (c === 0) kind = "clear";
    else if (c === 1 || c === 2) kind = "partly";
    else if (c === 3) kind = "overcast";
    else if (c === 45 || c === 48) kind = "fog";
    else if (c === 51 || c === 53 || c === 55 || c === 61 || c === 63) kind = "rain";
    else if (c === 56 || c === 57 || c === 66 || c === 67) kind = "sleet";
    else if (c === 65) kind = "heavyRain";
    else if (c === 71 || c === 73 || c === 77) kind = "snow";
    else if (c === 75) kind = "heavySnow";
    else if (c === 80 || c === 81) kind = "shower";
    else if (c === 82) kind = "heavyRain";
    else if (c === 85 || c === 86) kind = "snow";
    else if (c === 95 || c === 96 || c === 99) kind = "thunder";
    return { kind, text: KIND_TEXT[kind], icon: iconFor(kind, isDay) };
}
function dirText(deg) {
    const d = num(deg);
    if (d === null) return "";
    const names = ["北风", "东北风", "东风", "东南风", "南风", "西南风", "西风", "西北风"];
    return names[Math.round((((d % 360) + 360) % 360) / 45) % 8];
}
function clockFromIso(value) {
    const match = /T(\d{2}):(\d{2})/.exec(String(value == null ? "" : value));
    return match ? match[1] + ":" + match[2] : "";
}

function parseCma(ctx) {
    const view = parseJson(srcText(ctx.sources, "cmaview"));
    const data = view && view.data && typeof view.data === "object" ? view.data : null;
    if (!data) return null;
    const location = data.location && typeof data.location === "object" ? data.location : null;
    const daily = [];
    if (Array.isArray(data.daily)) {
        for (const row of data.daily.slice(0, 7)) {
            if (!row) continue;
            const date = dateKeyOf(row.date);
            const high = num(row.high);
            const low = num(row.low);
            if (!date || high === null || low === null) continue;
            const cond = cmaCondition(row.dayCode, row.dayText, true);
            daily.push({
                date, high, low, kind: cond.kind, text: cond.text, icon: cond.icon,
                wind: typeof row.dayWindScale === "string" ? row.dayWindScale : "", pop: null
            });
        }
    }
    let current = null;
    const nowData = data.now && typeof data.now === "object" ? data.now : null;
    const temp = nowData ? num(nowData.temperature) : null;
    if (temp !== null) {
        const base = daily[0] || null;
        current = {
            temp,
            feels: num(nowData.feelst),
            humidity: num(nowData.humidity),
            pressure: num(nowData.pressure),
            windSpeed: num(nowData.windSpeed),
            windDir: typeof nowData.windDirection === "string" ? nowData.windDirection : "",
            windScale: typeof nowData.windScale === "string" ? nowData.windScale : "",
            precip: num(nowData.precipitation),
            kind: base ? base.kind : "unknown",
            text: base ? base.text : "",
            icon: base ? base.icon : "cloud"
        };
    }
    if (!current && !daily.length) return null;
    return {
        key: "cma",
        place: location && typeof location.name === "string" ? location.name : "",
        updatedAt: parseLocalDateTime(data.lastUpdate, ctx.offset),
        current, daily, hourly: [], sun: null,
        lat: location ? num(location.latitude) : null,
        lon: location ? num(location.longitude) : null
    };
}
function parseCn(ctx) {
    const text = srcText(ctx.sources, "cn");
    if (!text || text.indexOf("class=\"sky") < 0) return null;
    const titleMatch = /<title>([^<]*)<\/title>/.exec(text);
    const place = titleMatch ? titleMatch[1].replace(/天气预报.*$/, "").trim() : "";
    const hiddenMatch = /id="hidden_title"\s+value="([^"]*)"/.exec(text);
    const hidden = hiddenMatch ? hiddenMatch[1] : "";
    const rangeMatch = /(-?\d+)\/(-?\d+)°C/.exec(hidden);
    const hiddenLow = rangeMatch ? num(rangeMatch[1]) : null;
    const hiddenHigh = rangeMatch ? num(rangeMatch[2]) : null;
    const anchorMatch = /(\d{1,2})月(\d{1,2})日/.exec(hidden);
    let anchorKey = ctx.todayKey;
    if (anchorMatch) {
        const month = +anchorMatch[1];
        const day = +anchorMatch[2];
        const year = +ctx.todayKey.slice(0, 4);
        let stamp = Date.UTC(year, month - 1, day);
        const todayStamp = Date.parse(ctx.todayKey + "T00:00:00Z");
        if (stamp - todayStamp > 180 * 86400000) stamp = Date.UTC(year - 1, month - 1, day);
        else if (todayStamp - stamp > 180 * 86400000) stamp = Date.UTC(year + 1, month - 1, day);
        const d = new Date(stamp);
        anchorKey = d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
    }
    const updateMatch = /id="update_time"\s+value="([^"]*)"/.exec(text);
    let updatedAt = null;
    if (updateMatch) {
        const hm = /^(\d{1,2}):(\d{2})/.exec(updateMatch[1]);
        if (hm) {
            const base = Date.parse(anchorKey + "T00:00:00Z");
            if (Number.isFinite(base)) updatedAt = base + (+hm[1]) * 3600000 + (+hm[2]) * 60000 - ctx.offset * 60000;
        }
    }
    const blocks = text.split(/<li class="sky/).slice(1);
    const daily = [];
    for (let i = 0; i < Math.min(blocks.length, 7); i++) {
        const block = blocks[i];
        const weaMatch = /class="wea"[^>]*>([^<]*)</.exec(block) || /title="([^"]*)"[^>]*class="wea"/.exec(block);
        const textValue = weaMatch ? weaMatch[1].trim() : "";
        const codeMatch = /\bpng40\s+d(\d{2})/.exec(block);
        const code = codeMatch ? +codeMatch[1] : null;
        const highMatch = /<span>(-?\d+)℃<\/span>/.exec(block);
        const lowMatch = /<i>(-?\d+)℃<\/i>/.exec(block);
        let high = highMatch ? +highMatch[1] : null;
        let low = lowMatch ? +lowMatch[1] : null;
        if (i === 0 && hiddenHigh !== null && hiddenLow !== null) {
            high = hiddenHigh;
            low = hiddenLow;
        }
        if (high === null || low === null) continue;
        const windMatch = /class="win"[\s\S]*?<i>([^<]*)<\/i>/.exec(block);
        const cond = cmaCondition(code, textValue, true);
        daily.push({
            date: addDaysKey(anchorKey, i), high, low,
            kind: cond.kind, text: textValue || cond.text, icon: cond.icon,
            wind: windMatch ? windMatch[1].trim() : "", pop: null
        });
    }
    if (!daily.length) return null;
    return { key: "cn", place, updatedAt, current: null, daily, hourly: [], sun: null };
}
function parseOpen(ctx) {
    const doc = parseJson(srcText(ctx.sources, "open"));
    if (!doc || !doc.current || !doc.daily) return null;
    const cur = doc.current;
    const temp = num(cur.temperature_2m);
    if (temp === null) return null;
    const isDay = cur.is_day === 0 ? false : true;
    const cond = wmoCondition(cur.weather_code, isDay);
    const current = {
        temp,
        feels: num(cur.apparent_temperature),
        humidity: num(cur.relative_humidity_2m),
        pressure: num(cur.pressure_msl),
        windSpeed: num(cur.wind_speed_10m),
        windDir: dirText(num(cur.wind_direction_10m)),
        windScale: "",
        precip: num(cur.precipitation),
        kind: cond.kind, text: cond.text, icon: cond.icon
    };
    const daily = [];
    const dt = doc.daily.time || [];
    for (let i = 0; i < Math.min(dt.length, 7); i++) {
        const date = dateKeyOf(dt[i]);
        const high = num((doc.daily.temperature_2m_max || [])[i]);
        const low = num((doc.daily.temperature_2m_min || [])[i]);
        if (!date || high === null || low === null) continue;
        const c = wmoCondition((doc.daily.weather_code || [])[i], true);
        daily.push({
            date, high, low, kind: c.kind, text: c.text, icon: c.icon,
            wind: "", pop: num((doc.daily.precipitation_probability_max || [])[i])
        });
    }
    const hourly = [];
    const ht = (doc.hourly && doc.hourly.time) || [];
    for (let i = 0; i < ht.length; i++) {
        const at = isoLocalEpoch(ht[i], ctx.offset);
        const t = num((doc.hourly.temperature_2m || [])[i]);
        if (at === null || t === null) continue;
        const hour = localHour(at, ctx.offset);
        const c = wmoCondition((doc.hourly.weather_code || [])[i], hour >= 6 && hour < 18);
        hourly.push({ at, temp: t, kind: c.kind, icon: c.icon, pop: num((doc.hourly.precipitation_probability || [])[i]) });
    }
    const rise = (doc.daily.sunrise || [])[0];
    const set = (doc.daily.sunset || [])[0];
    const sun = rise && set ? {
        rise: clockFromIso(rise), set: clockFromIso(set),
        riseAt: isoLocalEpoch(rise, ctx.offset), setAt: isoLocalEpoch(set, ctx.offset)
    } : null;
    return {
        key: "open", place: "", updatedAt: isoLocalEpoch(cur.time, ctx.offset),
        current, daily, hourly, sun
    };
}

function readSettings(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const provider = ["auto", "cma", "cn", "open"].indexOf(s.provider) >= 0 ? s.provider : "auto";
    const days = num(s.days);
    return {
        provider,
        city: String(s.city == null ? "" : s.city).trim() || "烟台",
        cma: String(s.cma_station == null ? "" : s.cma_station).trim() || "54765",
        cn: String(s.cn_code == null ? "" : s.cn_code).trim() || "101120501",
        lat: num(s.lat) === null ? 37.48 : num(s.lat),
        lon: num(s.lon) === null ? 121.44 : num(s.lon),
        unit: s.unit === "f" ? "f" : "c",
        days: clamp(Math.round(days === null ? 5 : days), 3, 7),
        hourly: s.hourly !== "false" && s.hourly !== "off" && s.hourly !== false,
        pinned: s.pinned !== "false" && s.pinned !== "off" && s.pinned !== false
    };
}
function mergePop(daily, openDaily) {
    if (!openDaily || !openDaily.length) return daily;
    const map = {};
    openDaily.forEach((row) => { map[row.date] = row; });
    return daily.map((row) => {
        const extra = map[row.date];
        if (!extra) return row;
        return Object.assign({}, row, { pop: extra.pop === null ? row.pop : extra.pop });
    });
}
function deriveIsDay(now, offset, sun) {
    if (sun && Number.isFinite(sun.riseAt) && Number.isFinite(sun.setAt)) {
        return now >= sun.riseAt && now <= sun.setAt;
    }
    const hour = localHour(now, offset);
    return hour >= 6 && hour < 18;
}
function buildModel(ctx) {
    const parts = { cma: parseCma(ctx), cn: parseCn(ctx), open: parseOpen(ctx) };
    const base = ["cma", "cn", "open"];
    const order = ctx.cfg.provider === "auto" ? base : [ctx.cfg.provider].concat(base.filter((k) => k !== ctx.cfg.provider));
    const list = order.map((k) => parts[k]).filter((p) => p && (p.current || (p.daily && p.daily.length)));
    if (!list.length) return null;
    const curPart = list.find((p) => p.current && num(p.current.temp) !== null) || null;
    const dailyPart = list.find((p) => p.daily && p.daily.length) || null;
    const openPart = parts.open;
    const place = (curPart && curPart.place) || (dailyPart && dailyPart.place) || ctx.cfg.city;
    let current = curPart ? Object.assign({}, curPart.current) : null;
    const sun = (openPart && openPart.sun) || null;
    if (current) {
        const isDay = deriveIsDay(ctx.now, ctx.offset, sun);
        const kind = KIND_TEXT[current.kind] ? current.kind : "unknown";
        current.kind = kind;
        current.text = current.text || KIND_TEXT[kind];
        current.icon = iconFor(kind, isDay);
        current.isDay = isDay;
    }
    let daily = dailyPart ? dailyPart.daily.slice(0, ctx.cfg.days) : [];
    if (daily.length && openPart && openPart.daily.length && dailyPart.key !== "open") {
        daily = mergePop(daily, openPart.daily);
    }
    let hourly = openPart && openPart.hourly.length
        ? openPart.hourly.filter((h) => h.at >= ctx.now - 1800000)
        : [];
    hourly = hourly.slice(0, 6).map((h) => Object.assign({}, h, { isDay: deriveIsDay(h.at, ctx.offset, sun) }));
    const providerKey = (curPart && curPart.key) || (dailyPart && dailyPart.key) || "auto";
    return {
        place, current, daily, hourly, sun,
        updatedAt: (curPart && curPart.updatedAt) || (dailyPart && dailyPart.updatedAt) || null,
        providerKey,
        providerLabel: PROVIDER_LABEL[providerKey] || "多源"
    };
}
function compactModel(model) {
    return {
        place: model.place,
        current: model.current,
        daily: model.daily,
        hourly: model.hourly,
        sun: model.sun,
        updatedAt: model.updatedAt,
        providerKey: model.providerKey,
        providerLabel: model.providerLabel
    };
}
function T(text, x, y, size, options) {
    return Object.assign({ text: String(text), at: [x, y], size }, options || {});
}
function buildCanvas(model, ctx, unit, offline) {
    const nodes = [];
    const cfg = ctx.cfg;
    const days = model && model.daily.length ? Math.min(cfg.days, model.daily.length) : cfg.days;
    const hasHourly = Boolean(model && model.hourly.length >= 3 && cfg.hourly);
    const dailyTop = hasHourly ? 228 : 158;
    const footerY = dailyTop + days * 19 + 12;
    const height = footerY + 8;
    const clock = localClock(ctx.now, ctx.offset);
    const updatedClock = model && model.updatedAt ? localClock(model.updatedAt, ctx.offset) : clock;
    const stale = Boolean(model && model.updatedAt && ctx.now - model.updatedAt > STALE_MS);
    const place = (model && model.place) || cfg.city;
    const label = offline ? "离线" : (model && model.providerLabel) || PROVIDER_LABEL[cfg.provider] || "多源";
    const metaText = offline
        ? "离线 · 上次 " + updatedClock
        : (stale ? "旧数据 · " : "") + label + " · 更新 " + updatedClock;
    nodes.push(T(clip(place, 12), 2, 22, 16.5, { weight: 700, fill: "$text" }));
    nodes.push(T(clip(metaText, 28), 2, 39, 9, { fill: stale || offline ? ACCENT : "$dim" }));
    nodes.push({ rect: [286, 7, 38, 24], r: 12, fill: "$card", hover: { fill: "$track" }, hit: { action: unit === "c" ? "unit-f" : "unit-c" } });
    nodes.push(T(unit === "c" ? "°C" : "°F", 305, 23, 9.5, { align: "center", fill: "$muted" }));
    nodes.push({ rect: [330, 7, 58, 24], r: 12, fill: "$card", hover: { fill: "$track" }, hit: { action: "refresh" } });
    nodes.push(T("刷新", 359, 23, 9.5, { align: "center", fill: "$muted" }));
    if (!model) {
        nodes.push(T("天气数据暂不可用", 195, 84, 14, { align: "center", weight: 700, fill: "$text" }));
        nodes.push(T(clip("检查网络、站号或城市代码后，点右上角刷新", 24), 195, 106, 9.5, { align: "center", fill: "$muted" }));
        return { height: 150, nodes };
    }
    const current = model.current;
    nodes.push({ rect: [2, 48, 48, 48], r: 24, fill: "#4C9BE81A" });
    nodes.push.apply(nodes, glyphNodes(current ? current.kind : "cloudy", current ? current.isDay : true, [3, 49, 46, 46], ACCENT));
    const bigTemp = current ? tempText(current.temp, unit) : (model.daily[0] ? tempText(model.daily[0].high, unit) : "—");
    nodes.push(T(bigTemp, 56, 92, 36, { weight: 800, fill: "$text" }));
    const condText = current ? (current.text || KIND_TEXT[current.kind] || "多云") : (model.daily[0] ? model.daily[0].text : "");
    nodes.push(T(clip(condText || "—", 10), 58, 108, 10.5, { fill: "$muted" }));
    const feelsText = current && current.feels !== null
        ? "体感 " + tempText(current.feels, unit)
        : (model.daily[0] ? "今日 " + tempText(model.daily[0].low, unit) + "~" + tempText(model.daily[0].high, unit) : "");
    nodes.push(T(clip(feelsText, 18), 58, 122, 9.5, { fill: "$dim" }));
    const chips = [];
    if (current) {
        chips.push(["湿度", current.humidity === null ? "—" : Math.round(current.humidity) + "%"]);
        chips.push(["风", windText(current) || "—"]);
        chips.push(["气压", current.pressure === null ? "—" : Math.round(current.pressure) + "hPa"]);
        chips.push(["降水概率", model.daily[0] && model.daily[0].pop !== null ? Math.round(model.daily[0].pop) + "%" : "—"]);
    } else if (model.daily[0]) {
        chips.push(["今日高", tempText(model.daily[0].high, unit)]);
        chips.push(["今日低", tempText(model.daily[0].low, unit)]);
        chips.push(["降水概率", model.daily[0].pop === null ? "—" : Math.round(model.daily[0].pop) + "%"]);
        chips.push(["日出", model.sun && model.sun.rise ? model.sun.rise : "—"]);
    }
    if (chips.length) {
        const gap = 6;
        const width = (390 - gap * (chips.length - 1)) / chips.length;
        chips.forEach(([name, value], index) => {
            const x = index * (width + gap);
            nodes.push({ rect: [x, 126, width, 26], r: 8, fill: "$card" });
            nodes.push(T(name, x + 8, 136, 8.5, { fill: "$dim" }));
            nodes.push(T(clip(value, 7), x + 8, 148, 11, { weight: 700, fill: "$text" }));
        });
    }
    if (hasHourly) {
        nodes.push({ rect: [0, 156, 390, 60], r: 12, fill: "$card" });
        for (let i = 0; i < Math.min(6, model.hourly.length); i++) {
            const hour = model.hourly[i];
            const center = 32.5 + i * 65;
            nodes.push(T(localHour(hour.at, ctx.offset) + "时", center, 172, 8.5, { align: "center", fill: "$dim" }));
            nodes.push.apply(nodes, glyphNodes(hour.kind, hour.isDay, [center - 9, 176, 18, 18], ACCENT));
            nodes.push(T(tempText(hour.temp, unit), center, 211, 11.5, { align: "center", weight: 700, fill: "$text" }));
        }
    }
    if (!model.daily.length) {
        nodes.push(T("暂无多日预报", 195, dailyTop + 20, 10, { align: "center", fill: "$dim" }));
    }
    const weekLow = model.daily.length ? Math.min.apply(null, model.daily.map((d) => d.low)) : 0;
    const weekHigh = model.daily.length ? Math.max.apply(null, model.daily.map((d) => d.high)) : 1;
    const span = Math.max(1, weekHigh - weekLow);
    model.daily.forEach((row, index) => {
        const baseline = dailyTop + index * 19 + 13;
        if (index === 0) nodes.push({ rect: [0, baseline - 13, 390, 18], r: 6, fill: "#4C9BE814" });
        nodes.push(T(dayLabel(row.date, ctx.todayKey), 2, baseline, 10, { weight: index === 0 ? 700 : 600, fill: "$text" }));
        nodes.push(T(shortDate(row.date), 38, baseline, 9, { fill: "$dim" }));
        nodes.push.apply(nodes, glyphNodes(row.kind, true, [74, baseline - 11, 13, 13], ACCENT));
        nodes.push(T(clip(row.text, 6), 94, baseline, 9.5, { fill: "$muted" }));
        if (row.pop !== null && row.pop !== undefined) {
            nodes.push(T(Math.round(row.pop) + "%", 158, baseline, 8.5, { fill: ACCENT }));
        }
        nodes.push({ rect: [196, baseline - 4, 86, 5], r: 2.5, fill: "$track" });
        const left = 196 + clamp((row.low - weekLow) / span, 0, 1) * 86;
        const right = 196 + clamp((row.high - weekLow) / span, 0, 1) * 86;
        nodes.push({ rect: [Math.round(left * 10) / 10, baseline - 4, Math.max(2, Math.round((right - left) * 10) / 10), 5], r: 2.5, fill: ACCENT });
        nodes.push(T(tempText(row.high, unit) + "/" + tempText(row.low, unit), 388, baseline, 9.5, { align: "right", weight: index === 0 ? 700 : 400, fill: "$text" }));
    });
    const sunText = model.sun && model.sun.rise && model.sun.set ? " · 日出 " + model.sun.rise + " 日落 " + model.sun.set : "";
    const footText = (offline ? "离线 · 上次 " : "更新 ") + updatedClock + " · " + label + sunText;
    nodes.push(T(clip(footText, 42), 2, footerY, 8.5, { fill: stale || offline ? ACCENT : "$dim" }));
    return { height, nodes };
}
function windText(current) {
    if (!current) return "";
    const dir = String(current.windDir || "").replace(/风$/, "");
    if (current.windScale) return (dir ? dir + " " : "") + current.windScale;
    if (num(current.windSpeed) !== null) {
        return (dir ? dir + " " : "") + current.windSpeed.toFixed(1) + "m/s";
    }
    return dir;
}
function statusOf(model, ctx, unit, offline) {
    if (!model) return { state: "offline", label: "天气数据暂不可用", summary: "等待天气数据" };
    const bits = [model.place];
    if (model.current) bits.push(model.current.text, tempText(model.current.temp, unit));
    else if (model.daily[0]) bits.push(model.daily[0].text, tempText(model.daily[0].low, unit) + "~" + tempText(model.daily[0].high, unit));
    const seconds = model.updatedAt ? Math.floor(model.updatedAt / 1000) : Math.floor(ctx.now / 1000);
    return {
        state: offline ? "offline" : "succeeded",
        label: "天气 · " + model.place,
        summary: bits.filter(Boolean).join(" "),
        observed_at: seconds,
        expires_at: Math.floor(ctx.now / 1000) + REFRESH_SECONDS + 300
    };
}
function toPinned(model, ctx, unit) {
    if (!model || !model.current || !ctx.cfg.pinned) return null;
    const value = tempText(model.current.temp, unit);
    const nodes = glyphNodes(model.current.kind, model.current.isDay, [0, 1, 20, 20], ACCENT);
    nodes.push(T(value, 23, 15, 12.5, { weight: 700, fill: "$text" }));
    return {
        canvas: {
            width: clamp(24 + String(value).length * 8 + 6, 1, 156),
            nodes: nodes
        }
    };
}
function toCard(model, ctx) {
    if (!model) return "天气数据暂不可用";
    const unit = ctx.unit;
    const bits = [];
    if (model.place) bits.push(model.place);
    const today = model.daily[0];
    if (model.current) {
        if (model.current.text) bits.push(model.current.text);
        bits.push(tempText(model.current.temp, unit));
    } else if (today) {
        if (today.text) bits.push(today.text);
        bits.push(tempText(today.high, unit) + "/" + tempText(today.low, unit));
    }
    if (today && model.current) bits.push("今日 " + tempText(today.low, unit) + "~" + tempText(today.high, unit));
    return bits.filter(Boolean).join(" ");
}
function loadStorage(raw, cfg) {
    const storage = raw && typeof raw === "object" ? Object.assign({}, raw) : {};
    if (storage.baseUnit && storage.baseUnit !== cfg.unit) delete storage.unit;
    storage.baseUnit = cfg.unit;
    if (storage.unit !== "c" && storage.unit !== "f") storage.unit = cfg.unit;
    return storage;
}
function refresh(input) {
    const source = input && typeof input === "object" ? input : {};
    const offset = source.tz && num(source.tz.offset_minutes) !== null ? num(source.tz.offset_minutes) : 480;
    const now = num(source.now) === null ? Date.now() : num(source.now);
    const todayKey = typeof source.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(source.today)
        ? source.today : localDateKey(now, offset);
    const cfg = readSettings(source.settings);
    const storage = loadStorage(source.storage, cfg);
    const unit = storage.unit;
    const ctx = { cfg, sources: source.sources || {}, now, offset, todayKey, unit };
    const live = buildModel(ctx);
    const last = storage.last && typeof storage.last === "object" ? storage.last : null;
    const offline = !live;
    const model = live || (last ? Object.assign({}, last) : null);
    const status = statusOf(model, ctx, unit, offline);
    const canvas = buildCanvas(model, ctx, unit, offline);
    const pinned = toPinned(model, ctx, unit);
    const card = toCard(model, ctx);
    return {
        status,
        canvas,
        pinned,
        card,
        storage: { unit, baseUnit: cfg.unit, last: live ? compactModel(live) : storage.last }
    };
}
function action(input) {
    const source = input && typeof input === "object" ? input : {};
    const id = source.action && typeof source.action.id === "string" ? source.action.id : "";
    const storage = source.storage && typeof source.storage === "object" ? Object.assign({}, source.storage) : {};
    if (id === "unit-c" || id === "unit-f") {
        storage.unit = id.slice(-1);
        storage.baseUnit = readSettings(source.settings).unit;
    }
    return refresh(Object.assign({}, source, { storage }));
}
