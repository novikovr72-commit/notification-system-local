import { ncGet } from "./notificationConstructorApi";

/**
 * Все коды косвенных атрибутов (справочник RA). Бэкенд отдаёт максимум 200 строк за запрос — крутим offset.
 */
export async function fetchAllResolvedAttributeCodes(apiBaseUrl) {
  const codes = new Set();
  const limit = 200;
  let offset = 0;
  const sort = JSON.stringify([{ field: "attributeCode", direction: "ASC" }]);
  for (;;) {
    const path = `/resolved-attributes?limit=${limit}&offset=${offset}&sort=${encodeURIComponent(sort)}`;
    const data = await ncGet(apiBaseUrl, path);
    const items = Array.isArray(data.items) ? data.items : [];
    for (const row of items) {
      const c = String(row.attributeCode ?? row.attribute_code ?? "").trim();
      if (c) {
        codes.add(c);
      }
    }
    if (items.length < limit) {
      break;
    }
    offset += limit;
    if (offset > 100_000) {
      break;
    }
  }
  return [...codes].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function normalizeBooleanActive(raw) {
  if (raw === false || raw === 0) {
    return false;
  }
  if (raw === true || raw === 1) {
    return true;
  }
  const s = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (s === "false" || s === "0" || s === "нет") {
    return false;
  }
  if (s === "true" || s === "1" || s === "да") {
    return true;
  }
  return true;
}

/**
 * Все расчётные атрибуты с описанием (для панели «Параметры» в визуальном редакторе канала).
 * @returns {Promise<Array<{ code: string, description: string, isActive: boolean }>>}
 */
export async function fetchAllResolvedAttributeToolbarRows(apiBaseUrl) {
  const out = [];
  const limit = 200;
  let offset = 0;
  const sort = JSON.stringify([{ field: "attributeCode", direction: "ASC" }]);
  for (;;) {
    const path = `/resolved-attributes?limit=${limit}&offset=${offset}&sort=${encodeURIComponent(sort)}`;
    const data = await ncGet(apiBaseUrl, path);
    const items = Array.isArray(data.items) ? data.items : [];
    for (const row of items) {
      const code = String(row.attributeCode ?? row.attribute_code ?? "").trim();
      if (!code) {
        continue;
      }
      const activeFlag = row.isActive ?? row.is_active;
      out.push({
        code,
        description: String(row.description ?? "").trim(),
        isActive: normalizeBooleanActive(activeFlag)
      });
    }
    if (items.length < limit) {
      break;
    }
    offset += limit;
    if (offset > 100_000) {
      break;
    }
  }
  out.sort((a, b) => a.code.localeCompare(b.code, "ru"));
  return out;
}

/**
 * Все прямые показатели (код + описание) для выбора «входящего параметра» в группах SQL.
 */
export async function fetchAllDirectEventParameterRows(apiBaseUrl) {
  const out = [];
  const limit = 200;
  let offset = 0;
  const sort = JSON.stringify([{ field: "attributeCode", direction: "ASC" }]);
  for (;;) {
    const path = `/direct-event-parameters?limit=${limit}&offset=${offset}&sort=${encodeURIComponent(sort)}`;
    const data = await ncGet(apiBaseUrl, path);
    const items = Array.isArray(data.items) ? data.items : [];
    for (const row of items) {
      const code = String(row.attributeCode ?? "").trim();
      if (!code) {
        continue;
      }
      out.push({
        code,
        description: String(row.description ?? "").trim()
      });
    }
    if (items.length < limit) {
      break;
    }
    offset += limit;
    if (offset > 100_000) {
      break;
    }
  }
  out.sort((a, b) => a.code.localeCompare(b.code, "ru"));
  return out;
}

/**
 * Коды неактивных событийных и расчётных атрибутов (верхний регистр) для подсветки в SQL группы.
 */
export async function fetchInactiveDirectAndResolvedAttributeCodesUpper(apiBaseUrl) {
  const directUpper = new Set();
  const resolvedUpper = new Set();
  const limit = 200;
  const sort = encodeURIComponent(JSON.stringify([{ field: "attributeCode", direction: "ASC" }]));
  async function walk(pathPrefix, target) {
    let offset = 0;
    for (;;) {
      const path = `${pathPrefix}?limit=${limit}&offset=${offset}&sort=${sort}&isActive=false`;
      const data = await ncGet(apiBaseUrl, path);
      const items = Array.isArray(data.items) ? data.items : [];
      for (const row of items) {
        const c = String(row.attributeCode ?? row.attribute_code ?? "")
          .trim()
          .toUpperCase();
        if (c) {
          target.add(c);
        }
      }
      if (items.length < limit) {
        break;
      }
      offset += limit;
      if (offset > 100_000) {
        break;
      }
    }
  }
  await Promise.all([walk("/direct-event-parameters", directUpper), walk("/resolved-attributes", resolvedUpper)]);
  return { directUpper, resolvedUpper };
}
