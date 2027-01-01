package controller

import (
	"strconv"

	"github.com/bitmaster-sk/rurdesk/api/internal/errs"
	"github.com/gin-gonic/gin"
)

const (
	pageLimitDefault = 30
	pageLimitMax     = 100
)

func queryPageLimit(c *gin.Context) (int, error) {
	value := c.Query("limit")
	if value == "" {
		return pageLimitDefault, nil
	}
	limit, err := strconv.Atoi(value)
	if err != nil || limit < 1 || limit > pageLimitMax {
		return 0, errs.ErrBadRequest.WithMessage("limit must be between 1 and 100")
	}
	return limit, nil
}

// queryId returns nil when the query does not have the parameter.
func queryId(c *gin.Context, name string) (*int64, error) {
	value := c.Query(name)
	if value == "" {
		return nil, nil
	}
	id, err := strconv.ParseInt(value, 10, 64)
	if err != nil || id < 1 {
		return nil, errs.ErrBadRequest.WithMessage(name + " must be a positive number")
	}
	return &id, nil
}
