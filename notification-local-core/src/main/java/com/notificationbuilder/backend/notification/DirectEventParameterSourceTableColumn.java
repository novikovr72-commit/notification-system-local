package com.notificationbuilder.backend.notification;

/**
 * Описание колонки настроечной таблицы при синхронизации прямых параметров из БД. Отдельный top-level тип (не
 * вложенный {@code Outer$Inner}) — меньше сюрпризов в fat-jar. Публичная видимость — надёжная загрузка JVM при
 * связывании кода из того же JAR (прокси Spring, разные загрузчики).
 */
public record DirectEventParameterSourceTableColumn(String name, boolean jsonLike) {}
