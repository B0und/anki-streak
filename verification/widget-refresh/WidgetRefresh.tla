--------------------------- MODULE WidgetRefresh ---------------------------
CONSTANT SkipFreshnessCheck

VARIABLES current, queued, submitted, expectedAtHandoff

NoSnapshot == [reviews |-> "none", streak |-> "none", theme |-> "none", language |-> "none", questTarget |-> "none", size |-> "none"]

Init ==
    /\ current \in [reviews: {"none", "earlier"}, streak: {"confirmed"}, theme: {"miku"}, language: {"en"}, questTarget: {"initial"}, size: {"compact"}]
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
    /\ current.theme = "miku"
    /\ current' = [current EXCEPT !.theme = "emilia"]
    /\ UNCHANGED <<queued, submitted, expectedAtHandoff>>

ChangeStreak ==
    /\ current.streak # "updated"
    /\ current' = [current EXCEPT !.streak = IF current.streak = "confirmed" THEN "pending" ELSE "updated"]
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

Next == ReadFailed \/ ChangeReviews \/ ChangeStreak \/ ChangeTheme \/ ChangeLanguage \/ ChangeQuestTarget \/ Resize \/ ChangeQueue \/ QueuePublication \/ SubmitSnapshot

NoStalePublication == submitted = expectedAtHandoff /\ (submitted = NoSnapshot \/ submitted.reviews # "none")

=============================================================================
