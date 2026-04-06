package com.notificationbuilder.backend.notification.runtime;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Locale;
import java.util.Map;
/**
 * Форматирование значений плейсхолдеров канала (тип / формат / выравнивание / перенос) для HTML и скаляров.
 */
public final class PlaceholderFormatting {

    private PlaceholderFormatting() {}

    public static String formatCell(String raw, Map<String, ?> phRow) {
        if (raw == null) {
            raw = "";
        }
        String type = normalizeType(rowString(phRow, "valueType", "value_type"));
        String fmt = rowString(phRow, "displayFormat", "display_format");
        return switch (type) {
            case "number" -> formatNumber(raw, fmt);
            case "boolean" -> formatBoolean(raw);
            case "date", "datetime" -> formatDateTime(raw, type, fmt);
            default -> raw;
        };
    }

    /**
     * Задана ли фиксированная ширина «колонки» плейсхолдера (см. {@link #tdStyle} / обёртка скаляра в HTML).
     */
    public static boolean usesFixedColumnWidth(Map<String, ?> phRow) {
        if (phRow == null) {
            return false;
        }
        if (rowBool(phRow, "columnAutoWidth", "table_column_auto_width", true)) {
            return false;
        }
        return rowPositiveInt(phRow, "columnWidthPx", "table_column_width_px") != null;
    }

    /**
     * Оборачивает уже экранированный для HTML фрагмент в {@code span} с шириной/выравниванием, если задана
     * фикс. ширина колонки (для плейсхолдеров не в режиме таблицы или при скалярном fallback колонки таблицы).
     */
    public static String wrapScalarHtml(String htmlEscapedInner, Map<String, ?> phRow) {
        if (htmlEscapedInner == null) {
            htmlEscapedInner = "";
        }
        if (!usesFixedColumnWidth(phRow)) {
            return htmlEscapedInner;
        }
        StringBuilder sb = new StringBuilder();
        sb.append("display:inline-block;box-sizing:border-box;");
        sb.append(tdStyle(phRow));
        return "<span style=\"" + sb + "\">" + htmlEscapedInner + "</span>";
    }

    /** Inline-стили для &lt;td&gt; (перенос + выравнивание). */
    public static String tdStyle(Map<String, ?> phRow) {
        if (phRow == null) {
            return "white-space:normal;";
        }
        StringBuilder sb = new StringBuilder();
        String ha = horizToCss(rowString(phRow, "horizAlign", "horiz_align"));
        if (!ha.isEmpty()) {
            sb.append("text-align:").append(ha).append(";");
        }
        String va = vertToCss(rowString(phRow, "vertAlign", "vert_align"));
        if (!va.isEmpty()) {
            sb.append("vertical-align:").append(va).append(";");
        }
        boolean wrap = rowBool(phRow, "lineWrap", "line_wrap", true);
        if (wrap) {
            sb.append("white-space:normal;word-break:break-word;");
        } else {
            sb.append("white-space:nowrap;");
        }
        appendFixedTableColumnWidth(sb, phRow);
        return sb.toString();
    }

    /** Для &lt;th&gt; таблицы плейсхолдеров — горизонтальное выравнивание заголовка колонки. */
    public static String thStyle(Map<String, ?> phRow) {
        if (phRow == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        String ha = horizToCss(rowString(phRow, "horizAlign", "horiz_align"));
        if (!ha.isEmpty()) {
            sb.append("text-align:").append(ha).append(";");
        }
        appendFixedTableColumnWidth(sb, phRow);
        return sb.length() == 0 ? "" : sb.toString();
    }

    private static void appendFixedTableColumnWidth(StringBuilder sb, Map<String, ?> phRow) {
        if (phRow == null) {
            return;
        }
        boolean auto = rowBool(phRow, "columnAutoWidth", "table_column_auto_width", true);
        if (auto) {
            return;
        }
        Integer w = rowPositiveInt(phRow, "columnWidthPx", "table_column_width_px");
        if (w == null) {
            return;
        }
        sb.append("width:").append(w).append("px;max-width:").append(w).append("px;");
    }

    private static String normalizeType(String t) {
        if (t == null || t.isBlank()) {
            return "text";
        }
        return t.trim().toLowerCase(Locale.ROOT);
    }

    private static String rowString(Map<String, ?> row, String k1, String k2) {
        if (row == null) {
            return "";
        }
        Object v = row.get(k1);
        if (v == null) {
            v = row.get(k2);
        }
        return v == null ? "" : String.valueOf(v).trim();
    }

    private static boolean rowBool(Map<String, ?> row, String k1, String k2, boolean defaultVal) {
        if (row == null) {
            return defaultVal;
        }
        Object v = row.get(k1);
        if (v == null) {
            v = row.get(k2);
        }
        if (v == null) {
            return defaultVal;
        }
        if (Boolean.TRUE.equals(v)) {
            return true;
        }
        if (Boolean.FALSE.equals(v)) {
            return false;
        }
        if (v instanceof Number n) {
            return n.intValue() != 0;
        }
        String s = String.valueOf(v).trim().toLowerCase(Locale.ROOT);
        return "true".equals(s) || "1".equals(s) || "yes".equals(s) || "да".equals(s);
    }

    /** Положительное целое или {@code null} (в т.ч. при отсутствии ключа). */
    private static Integer rowPositiveInt(Map<String, ?> row, String k1, String k2) {
        if (row == null) {
            return null;
        }
        Object v = row.get(k1);
        if (v == null) {
            v = row.get(k2);
        }
        if (v == null) {
            return null;
        }
        if (v instanceof Number n) {
            int i = n.intValue();
            return i > 0 ? i : null;
        }
        try {
            int i = Integer.parseInt(String.valueOf(v).trim());
            return i > 0 ? i : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String horizToCss(String raw) {
        String s = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        if ("ЦЕНТР".equals(s) || "CENTER".equals(s) || "CENTRE".equals(s)) {
            return "center";
        }
        if ("СПРАВА".equals(s) || "RIGHT".equals(s)) {
            return "right";
        }
        if ("СЛЕВА".equals(s) || "LEFT".equals(s) || s.isEmpty()) {
            return "left";
        }
        return "left";
    }

    private static String vertToCss(String raw) {
        String s = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        if ("СЕРЕДИНА".equals(s) || "MIDDLE".equals(s) || "CENTER".equals(s)) {
            return "middle";
        }
        if ("НИЗ".equals(s) || "BOTTOM".equals(s)) {
            return "bottom";
        }
        return "top";
    }

    private static String formatBoolean(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if ("true".equals(s) || "1".equals(s) || "t".equals(s) || "yes".equals(s) || "да".equals(s)) {
            return "Да";
        }
        if ("false".equals(s) || "0".equals(s) || "f".equals(s) || "no".equals(s) || "нет".equals(s)) {
            return "Нет";
        }
        return raw;
    }

    private static String formatNumber(String raw, String pattern) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String normalized = raw.trim().replace(" ", "").replace(',', '.');
        BigDecimal num;
        try {
            num = new BigDecimal(normalized);
        } catch (NumberFormatException e) {
            return raw;
        }
        String p = pattern == null ? "" : pattern.trim();
        Locale ru = Locale.forLanguageTag("ru-RU");
        DecimalFormatSymbols sym = DecimalFormatSymbols.getInstance(ru);
        try {
            if ("#,##0.00".equals(p)) {
                DecimalFormat df = new DecimalFormat("#,##0.00", sym);
                df.setRoundingMode(RoundingMode.HALF_UP);
                return df.format(num);
            }
            if ("0".equals(p)) {
                return String.valueOf(num.setScale(0, RoundingMode.HALF_UP).longValue());
            }
            if (p.matches("^0(\\.0+)?$")) {
                int decimals = p.contains(".") ? p.length() - p.indexOf('.') - 1 : 0;
                DecimalFormat df =
                    new DecimalFormat(
                        "0." + "0".repeat(Math.max(0, decimals)),
                        sym
                    );
                df.setRoundingMode(RoundingMode.HALF_UP);
                return df.format(num);
            }
        } catch (Exception ignored) {
            return raw;
        }
        return num.toPlainString();
    }

    private static final DateTimeFormatter FMT_RU_DATE = DateTimeFormatter.ofPattern("dd.MM.uuuu");
    private static final DateTimeFormatter FMT_RU_DT = DateTimeFormatter.ofPattern("dd.MM.uuuu HH:mm:ss");
    private static final DateTimeFormatter FMT_ISO_DATE = DateTimeFormatter.ISO_LOCAL_DATE;
    private static final DateTimeFormatter FMT_ISO_DT = DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm:ss");

    private static String formatDateTime(String raw, String type, String pattern) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String src = raw.trim();
        LocalDateTime ldt = tryParseDateTime(src);
        if (ldt == null) {
            return raw;
        }
        boolean dateOnly = "date".equals(type);
        String fmt = pattern == null ? "" : pattern.trim().replace(";@", "");
        try {
            if (fmt.contains("YYYY-MM-DD") && !fmt.contains("HH")) {
                return ldt.toLocalDate().format(FMT_ISO_DATE);
            }
            if (fmt.contains("YYYY-MM-DD")) {
                return ldt.format(FMT_ISO_DT);
            }
            if (dateOnly || fmt.isEmpty() || fmt.startsWith("ДД")) {
                return ldt.toLocalDate().format(FMT_RU_DATE);
            }
            return ldt.format(FMT_RU_DT);
        } catch (Exception e) {
            return raw;
        }
    }

    private static LocalDateTime tryParseDateTime(String src) {
        String isoish = src.replace(' ', 'T');
        try {
            return LocalDateTime.parse(isoish);
        } catch (DateTimeParseException ignored) {
            // fall through
        }
        try {
            return LocalDate.parse(src).atStartOfDay();
        } catch (DateTimeParseException ignored) {
            // fall through
        }
        try {
            if (src.length() >= 19) {
                return LocalDateTime.parse(src.substring(0, 19).replace(' ', 'T'));
            }
        } catch (Exception ignored) {
        }
        return null;
    }
}
