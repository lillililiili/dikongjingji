package com.lowaltitude.inspection.application.serviceflow;

import java.util.UUID;

/** Customer-facing projection of the person assigned to a single visit. */
public record VisitPilot(UUID pilotId, String displayName, boolean certified) {}
