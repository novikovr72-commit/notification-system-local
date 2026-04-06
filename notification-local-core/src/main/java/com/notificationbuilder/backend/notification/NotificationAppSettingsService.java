package com.notificationbuilder.backend.notification;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NotificationAppSettingsService {

    private final NotificationSpSettingsRepository settingsRepository;
    private final ObjectMapper objectMapper;

    public NotificationAppSettingsService(
        NotificationSpSettingsRepository settingsRepository,
        ObjectMapper objectMapper
    ) {
        this.settingsRepository = settingsRepository;
        this.objectMapper = objectMapper;
    }

    public Map<String, Object> getAppSettings() {
        Map<String, Object> row = settingsRepository.getSettingsRowForApi();
        LinkedHashMap<String, Object> item = new LinkedHashMap<>();
        item.put("userAuditEnabled", Boolean.TRUE.equals(row.get("userAuditEnabled")));
        item.put("sidebarSectionsAsMenu", Boolean.TRUE.equals(row.get("sidebarSectionsAsMenu")));
        item.put("incomingLogPolicy", parseIncomingLogPolicy(row.get("incomingLogPolicyJson")));
        return Map.of("ok", true, "item", item);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> parseIncomingLogPolicy(Object raw) {
        try {
            String s = raw == null ? "{}" : String.valueOf(raw);
            Map<String, Object> m = objectMapper.readValue(s, Map.class);
            return m != null ? new LinkedHashMap<>(m) : new LinkedHashMap<>();
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }

    @Transactional
    public Map<String, Object> updateAppSettings(Map<String, Object> body) {
        Map<String, Object> b = body != null ? body : Map.of();
        if (b.containsKey("userAuditEnabled") || b.containsKey("user_audit_enabled")) {
            boolean userAudit = parseOnOff(b.get("userAuditEnabled"), b.get("user_audit_enabled"));
            settingsRepository.updateUserAuditEnabled(userAudit);
        }
        if (b.containsKey("sidebarSectionsAsMenu") || b.containsKey("sidebar_sections_as_menu")) {
            boolean sidebarMenu =
                parseOnOff(b.get("sidebarSectionsAsMenu"), b.get("sidebar_sections_as_menu"));
            settingsRepository.updateSidebarSectionsAsMenu(sidebarMenu);
        }
        if (b.containsKey("incomingLogPolicy") || b.containsKey("incoming_log_policy")) {
            Object pol = b.containsKey("incomingLogPolicy") ? b.get("incomingLogPolicy") : b.get("incoming_log_policy");
            try {
                String json = objectMapper.writeValueAsString(pol != null ? pol : new LinkedHashMap<>());
                settingsRepository.updateIncomingLogPolicyJson(json);
            } catch (Exception e) {
                throw new IllegalArgumentException("incomingLogPolicy: невалидные данные", e);
            }
        }
        return getAppSettings();
    }

    private static boolean parseOnOff(Object camel, Object snake) {
        Object raw = camel != null ? camel : snake;
        if (raw == null) {
            return false;
        }
        if (raw instanceof Boolean boo) {
            return boo;
        }
        String s = String.valueOf(raw).trim();
        if (s.isEmpty()) {
            return false;
        }
        String lower = s.toLowerCase();
        return "true".equals(lower)
            || "1".equals(lower)
            || "yes".equals(lower)
            || "on".equals(lower)
            || "вкл".equals(lower)
            || "включен".equals(lower)
            || "включено".equals(lower)
            || "enabled".equals(lower);
    }
}
