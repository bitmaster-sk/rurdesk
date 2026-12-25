package middleware

import (
	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/gin-gonic/gin"
)

// HumanOnly refuses agents, whether they use an API key or a run token. It runs after Auth.
func HumanOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		user, ok := extctx.GetUser(c.Request.Context())
		if !ok || user.IsAgent {
			// Not AbortWithStatus: it writes the headers, and ErrorRenderer then adds no body.
			_ = c.Error(errs.ErrForbidden.WithMessage("agents cannot use this run action"))
			c.Status(errs.ErrForbidden.HttpStatus())
			c.Abort()
			return
		}
		c.Next()
	}
}
