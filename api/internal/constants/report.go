package constants

const ReportVersion = 1

const (
	ReportEntityIssue = "issue"
	ReportEntityTrack = "track"
)

const (
	ReportOpCount  = "count"
	ReportOpSum    = "sum"
	ReportOpAvg    = "avg"
	ReportOpMedian = "median"
	ReportOpP85    = "p85"
)

const (
	ReportFieldProject   = "project"
	ReportFieldState     = IssueFieldState
	ReportFieldSeverity  = IssueFieldSeverity
	ReportFieldIssueType = IssueFieldIssueType
	ReportFieldAssignee  = IssueFieldAssignee
	ReportFieldAuthor    = IssueFieldAuthor
	ReportFieldTag       = IssueFieldTag
	ReportFieldSprint    = IssueFieldSprint
	ReportFieldIsOpen    = "isOpen"
	ReportFieldCreatedAt = IssueFieldCreatedAt
	ReportFieldUpdatedAt = IssueFieldUpdatedAt
	ReportFieldClosedAt  = IssueFieldClosedAt
	ReportFieldUser      = "user"
	ReportFieldIssue     = "issue"
	ReportFieldStartAt   = "startAt"
)

const (
	ReportMeasureEstimated = "estimated"
	ReportMeasureTracked   = "tracked"
	ReportMeasurePoints    = "points"
	ReportMeasureLeadTime  = "leadTime"
	ReportMeasureCycleTime = "cycleTime"
)

const (
	ReportBlockNumber = "number"
	ReportBlockText   = "text"
)

const (
	ReportBucketDay   = "day"
	ReportBucketWeek  = "week"
	ReportBucketMonth = "month"
)

const (
	ReportOrderValue = "value"
	ReportOrderLabel = "label"
)

const (
	ReportStatusOk    = "ok"
	ReportStatusError = "error"

	ReportErrorTimeout        = "TIMEOUT"
	ReportErrorBudget         = "BUDGET"
	ReportErrorTooManyBuckets = "TOO_MANY_BUCKETS"
	ReportErrorInternal       = "INTERNAL"

	ReportWarningUnknownValue = "unknownValue"
)

const (
	ReportMaxFilters         = 8
	ReportMaxBlocks          = 24
	ReportMaxGroups          = 100
	ReportDefaultGroups      = 20
	ReportMaxSeries          = 12
	ReportMaxBuckets         = 400
	ReportMaxValues          = 100
	ReportMaxTextLength      = 500
	ReportMaxDefinitionBytes = 32 << 10
	ReportMaxBodyBytes       = 64 << 10
	ReportMaxNameLength      = 100
	ReportMaxDescription     = 500
	ReportMaxPerAuthor       = 100
)
