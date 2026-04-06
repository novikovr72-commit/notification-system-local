package com.notificationbuilder.backend.notification;

/** Ошибка проверки SQL группы атрибутов; {@code sqlErrorLine} — 1-based строка в тексте, если удалось вычислить. */
public final class AttributeQuerySqlValidationException extends RuntimeException {

    private final Integer sqlErrorLine;

    public AttributeQuerySqlValidationException(String message, Integer sqlErrorLine) {
        super(message != null ? message : "Ошибка проверки SQL");
        this.sqlErrorLine = sqlErrorLine;
    }

    public Integer getSqlErrorLine() {
        return sqlErrorLine;
    }
}
