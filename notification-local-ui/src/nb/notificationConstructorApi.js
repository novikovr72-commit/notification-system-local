const HTTP_ERROR_GENERIC = new Set(["Bad Request", "Unauthorized", "Forbidden", "Not Found"]);

export async function readHttpErrorMessage(res) {
  const text = await res.text();
  try {
    const j = JSON.parse(text);
    if (j && typeof j === "object") {
      for (const key of ["message", "detail", "title", "error"]) {
        const v = j[key];
        if (typeof v === "string" && v.trim() && !HTTP_ERROR_GENERIC.has(v.trim())) {
          return v.trim();
        }
      }
    }
  } catch {
    //
  }
  return text.trim() || `HTTP ${res.status}`;
}

export function notificationApiBase(adminApiBaseUrl) {
  return `${String(adminApiBaseUrl ?? "").replace(/\/$/, "")}/notification`;
}

export async function ncGet(adminApiBaseUrl, path) {
  const base = notificationApiBase(adminApiBaseUrl);
  const res = await fetch(`${base}${path.startsWith("/") ? path : `/${path}`}`);
  if (!res.ok) {
    throw new Error(await readHttpErrorMessage(res));
  }
  return res.json();
}

/** Событие пользовательского аудита (запись в log-файл на сервере, если включено в sp_settings). */
export async function postUserAuditLog(adminApiBaseUrl, payload) {
  const base = notificationApiBase(adminApiBaseUrl);
  try {
    await fetch(`${base}/audit/log`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {})
    });
  } catch {
    //
  }
}

export async function ncSend(adminApiBaseUrl, path, method, body) {
  const base = notificationApiBase(adminApiBaseUrl);
  const res = await fetch(`${base}${path.startsWith("/") ? path : `/${path}`}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body ?? {})
  });
  if (!res.ok) {
    const text = await res.text();
    let message = text.trim() || `HTTP ${res.status}`;
    let sqlErrorLine = null;
    try {
      const j = JSON.parse(text);
      if (j && typeof j === "object") {
        for (const key of ["message", "detail", "title", "error"]) {
          const v = j[key];
          if (typeof v === "string" && v.trim() && !HTTP_ERROR_GENERIC.has(v.trim())) {
            message = v.trim();
            break;
          }
        }
        const lineRaw = j.sqlErrorLine ?? j.sql_error_line;
        if (typeof lineRaw === "number" && Number.isFinite(lineRaw) && lineRaw >= 1) {
          sqlErrorLine = Math.floor(lineRaw);
        } else if (lineRaw != null && String(lineRaw).trim() !== "") {
          const parsed = parseInt(String(lineRaw).trim(), 10);
          if (!Number.isNaN(parsed) && parsed >= 1) {
            sqlErrorLine = parsed;
          }
        }
      }
    } catch {
      //
    }
    const err = new Error(message);
    if (sqlErrorLine != null) {
      err.sqlErrorLine = sqlErrorLine;
    }
    throw err;
  }
  const text = await res.text();
  if (!text) {
    return { ok: true };
  }
  try {
    return JSON.parse(text);
  } catch {
    return { ok: true };
  }
}
