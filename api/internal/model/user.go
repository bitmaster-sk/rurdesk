package model

import (
	"encoding/json"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
)

type User struct {
	IdUser         int64      `json:"idUser"        db:"id_user"`
	Name           string     `json:"name"          db:"name"`
	Email          string     `json:"email"         db:"email"`
	ColorAvatarBg  string     `json:"colorAvatarBg" db:"color_avatar_bg"`
	Password       string     `json:"-"             db:"password"`
	IsAgent        bool       `json:"isAgent"         db:"is_agent"`
	IsAdmin        bool       `json:"isAdmin"       db:"is_admin"`
	IsActive       bool       `json:"isActive"      db:"is_active"`
	AvatarInitials *string    `json:"avatarInitials,omitempty" db:"avatar_initials"`
	IsBreakGlass   bool       `json:"isBreakGlass"   db:"is_break_glass"`
	IsPasswordless bool       `json:"isPasswordless" db:"is_passwordless"`
	LastLoginAt    *time.Time `json:"lastLoginAt"    db:"last_login_at"`
	IsScimManaged  bool       `json:"isScimManaged"  db:"is_scim_managed"`
	HasSsoIdentity bool       `json:"hasSsoIdentity" db:"-"`
}

type PublicUser struct {
	IdUser         int64   `json:"idUser"`
	Name           string  `json:"name"`
	Email          string  `json:"email"`
	ColorAvatarBg  string  `json:"colorAvatarBg"`
	IsAgent        bool    `json:"isAgent"`
	IsAdmin        bool    `json:"isAdmin"`
	IsActive       bool    `json:"isActive"`
	AvatarInitials *string `json:"avatarInitials,omitempty"`
}

func (u *User) Public() PublicUser {
	return PublicUser{
		IdUser:         u.IdUser,
		Name:           u.Name,
		Email:          u.Email,
		ColorAvatarBg:  u.ColorAvatarBg,
		IsAgent:        u.IsAgent,
		IsAdmin:        u.IsAdmin,
		IsActive:       u.IsActive,
		AvatarInitials: u.AvatarInitials,
	}
}

func (u *User) ActorType() string {
	if u.IsAgent {
		return constants.ActorTypeAgent
	}
	return constants.ActorTypeUser
}

func (u *User) MarshalBinary() ([]byte, error) {
	return json.Marshal(u)
}

func (u *User) UnmarshalBinary(data []byte) error {
	return json.Unmarshal(data, &u)
}

type LoginReq struct {
	Email                      string `json:"email" binding:"required,email,max=250"`
	Password                   string `json:"password" binding:"required,min=5,max=100"`
	HasExtendedSessionLifetime bool   `json:"hasExtendedSessionLifetime"`
}

type RegisterReq struct {
	Name     string `json:"name" binding:"required,min=5,max=250"`
	Email    string `json:"email" binding:"required,email,max=250"`
	Password string `json:"password" binding:"required,min=5,max=100"`
}

type UpdateUserReq struct {
	Name string `json:"name" binding:"required,min=1,max=250"`
	// Optional: when present, overrides the avatar background colour. Omitted → unchanged.
	ColorAvatarBg *string `json:"colorAvatarBg" binding:"omitempty,hexcolor"`
}

type ChangePasswordReq struct {
	CurrentPassword string `json:"currentPassword" binding:"required,min=5,max=100"`
	NewPassword     string `json:"newPassword" binding:"required,min=5,max=100"`
}

// AdminCreateUserReq is the body for POST /admin/user. For agents, Email/Password are ignored.
type AdminCreateUserReq struct {
	Name      string `json:"name"      binding:"required,min=1,max=250"`
	Email     string `json:"email"     binding:"omitempty,email,max=250"`
	Password  string `json:"password"  binding:"omitempty,min=5,max=100"`
	IsAgent   bool   `json:"isAgent"`
	IsAdmin   bool   `json:"isAdmin"`
	IdProject *int64 `json:"idProject"`
	Role      Role   `json:"role"`
	// Optional: when present, seeds the avatar background colour instead of a random one.
	ColorAvatarBg  *string `json:"colorAvatarBg" binding:"omitempty,hexcolor"`
	AvatarInitials *string `json:"avatarInitials" binding:"omitempty,max=2"`
}

// AdminCreateUserRes returns the created user. RawKey is set only for agents (shown once).
type AdminCreateUserRes struct {
	User
	RawKey string `json:"rawKey,omitempty"`
}

// AdminUpdateUserReq is the PATCH /admin/user/:idUser body. Every field is an
// optional pointer, serving the isAdmin/isActive toggles and the edit form —
// only present fields apply, and an explicit false for IsAdmin/IsActive
// differs from omitted.
type AdminUpdateUserReq struct {
	Name           *string          `json:"name"          binding:"omitempty,min=1,max=250"`
	Email          *string          `json:"email"         binding:"omitempty,email,max=250"`
	IsAdmin        *bool            `json:"isAdmin"`
	IsActive       *bool            `json:"isActive"`
	IsBreakGlass   *bool            `json:"isBreakGlass"`
	ColorAvatarBg  *string          `json:"colorAvatarBg" binding:"omitempty,hexcolor"`
	AvatarInitials Optional[string] `json:"avatarInitials,omitzero"`
}

type AdminSetPasswordReq struct {
	Password string `json:"password" binding:"required,min=5,max=100"`
}
