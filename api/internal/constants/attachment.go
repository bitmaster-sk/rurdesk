package constants

import "time"

// AttachmentTempLinkTTL is how long a one-time attachment link stays valid.
const AttachmentTempLinkTTL = 5 * time.Minute

// AttachmentTempLinkPathPrefix is the public path a one-time attachment link starts with; the
// token follows it. The request logger hides everything after it.
const AttachmentTempLinkPathPrefix = "/api/public/attachment-temp-link/"
