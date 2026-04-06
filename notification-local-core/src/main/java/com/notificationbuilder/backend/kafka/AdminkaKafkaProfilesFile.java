package com.notificationbuilder.backend.kafka;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.ArrayList;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
public class AdminkaKafkaProfilesFile {

    private int version = 1;
    private String activeProfileId = "";
    private List<AdminkaKafkaProfile> profiles = new ArrayList<>();
    private NotificationWorkerFileSection notificationWorker;
    /** {@code null} или {@code true} — по умолчанию (получение событий через брокер включено). */
    private Boolean eventsViaMessageBrokerEnabled;

    public int getVersion() {
        return version;
    }

    public void setVersion(int version) {
        this.version = version;
    }

    public String getActiveProfileId() {
        return activeProfileId;
    }

    public void setActiveProfileId(String activeProfileId) {
        this.activeProfileId = activeProfileId == null ? "" : activeProfileId;
    }

    public List<AdminkaKafkaProfile> getProfiles() {
        return profiles;
    }

    public void setProfiles(List<AdminkaKafkaProfile> profiles) {
        this.profiles = profiles != null ? profiles : new ArrayList<>();
    }

    public NotificationWorkerFileSection getNotificationWorker() {
        return notificationWorker;
    }

    public void setNotificationWorker(NotificationWorkerFileSection notificationWorker) {
        this.notificationWorker = notificationWorker;
    }

    public Boolean getEventsViaMessageBrokerEnabled() {
        return eventsViaMessageBrokerEnabled;
    }

    public void setEventsViaMessageBrokerEnabled(Boolean eventsViaMessageBrokerEnabled) {
        this.eventsViaMessageBrokerEnabled = eventsViaMessageBrokerEnabled;
    }
}
