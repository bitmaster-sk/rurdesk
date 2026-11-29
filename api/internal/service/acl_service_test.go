package service

import (
	"context"
	"testing"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/stretchr/testify/assert"
)

func TestScopeProjectRole(t *testing.T) {
	cases := []struct {
		name          string
		scope         *extctx.RunScope
		hasAccess     bool
		wantRole      model.Role
		wantHasAccess bool
	}{
		{"no scope keeps the role", nil, true, model.RoleOwner, true},
		{"agent access keeps the role", &extctx.RunScope{HasAgentAccess: true}, true, model.RoleOwner, true},
		{"agent access grants nothing the agent lacks", &extctx.RunScope{HasAgentAccess: true}, false, model.RoleOwner, false},
		{"the zero scope denies", &extctx.RunScope{}, true, "", false},
		{"a listed project is capped", &extctx.RunScope{IdsProject: []int64{1}, MaxRole: model.RoleViewer}, true, model.RoleViewer, true},
		{"an unlisted project is denied", &extctx.RunScope{IdsProject: []int64{2}, MaxRole: model.RoleViewer}, true, "", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			if tc.scope != nil {
				ctx = extctx.WithRunScope(ctx, *tc.scope)
			}
			role, hasAccess := scopeProjectRole(ctx, 1, model.RoleOwner, tc.hasAccess)

			assert.Equal(t, tc.wantHasAccess, hasAccess)
			if tc.wantHasAccess {
				assert.Equal(t, tc.wantRole, role)
			}
		})
	}
}
