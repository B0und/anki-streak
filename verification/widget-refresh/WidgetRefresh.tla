--------------------------- MODULE WidgetRefresh ---------------------------
CONSTANT SkipFreshnessCheck

VARIABLES current, queued, submitted, expectedAtHandoff

NoSnapshot == [reviews |-> "none", metrics |-> "none", theme |-> "none", transparency |-> "none", language |-> "none", questTarget |-> "none", size |-> "none", zone |-> "none"]

Init ==
    /\ current \in [reviews: {"none", "earlier"}, metrics: {"bundled"}, theme: {"miku"}, transparency: {"opaque"}, language: {"en"}, questTarget: {"initial"}, size: {"compact"}, zone: {"utc"}]
    /\ queued = NoSnapshot
    /\ submitted = NoSnapshot
    /\ expectedAtHandoff = NoSnapshot

ChangeReviews ==
    /\ current.reviews # "later"
    /\ current' = [current EXCEPT !.reviews = "later"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

ReadFailed ==
    /\ current.reviews \in {"earlier", "later"}
    /\ current' = [current EXCEPT !.reviews = "unavailable"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

ChangeTheme ==
    /\ current.theme # "emilia"
    /\ current' = [current EXCEPT !.theme = "emilia"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

ChangeTransparency ==
    /\ current.transparency = "opaque"
    /\ current' = [current EXCEPT !.transparency = "half"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

\* The phone commits both fields under the publication lock after approval.
ApplyAgentPatch ==
    /\ current.theme # "custom" \/ current.transparency # "half"
    /\ current' = [current EXCEPT !.theme = "custom", !.transparency = "half"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

RecalculateMetrics ==
    /\ current.metrics # "accepted"
    /\ current' = [current EXCEPT !.metrics = "accepted"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

ChangeLanguage ==
    /\ current.language = "en"
    /\ current' = [current EXCEPT !.language = "ru"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

ChangeQuestTarget ==
    /\ current.questTarget = "initial"
    /\ current' = [current EXCEPT !.questTarget = "edited"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

Resize ==
    /\ current.size = "compact"
    /\ current' = [current EXCEPT !.size = "tall"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

ChangeTimeZone ==
    /\ current.zone = "utc"
    /\ current' = [current EXCEPT !.zone = "shifted"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

ChangeQueue ==
    /\ current.reviews = "earlier"
    /\ current' = [current EXCEPT !.reviews = "none"]
    /\ queued' = NoSnapshot
    /\ UNCHANGED <<submitted, expectedAtHandoff>>

QueuePublication ==
    /\ current.reviews # "none"
    /\ queued = NoSnapshot
    /\ queued' = current
    /\ UNCHANGED <<current, submitted, expectedAtHandoff>>

SubmitSnapshot ==
    /\ queued # NoSnapshot
    /\ submitted' = IF SkipFreshnessCheck THEN queued ELSE current
    /\ expectedAtHandoff' = current
    /\ queued' = NoSnapshot
    /\ UNCHANGED current

Next == ReadFailed \/ ChangeReviews \/ RecalculateMetrics
        \/ ChangeTheme \/ ChangeTransparency \/ ApplyAgentPatch
        \/ ChangeLanguage \/ ChangeQuestTarget \/ Resize \/ ChangeTimeZone \/ ChangeQueue
        \/ QueuePublication \/ SubmitSnapshot

NoStalePublication == submitted = expectedAtHandoff /\ (submitted = NoSnapshot \/ submitted.reviews # "none")

=============================================================================
