package com.notificationbuilder.backend.notification;

import java.util.List;
import java.util.Map;

/** Ответ {@code GET /incoming-event-log/recent}: страница строк и общее число записей в таблице. */
public record IncomingEventLogRecentResponse(List<Map<String, Object>> items, long total) {}
