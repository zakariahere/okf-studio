//go:build !windows

package app

import "sync"

// Outside Windows the token is kept for the life of the process only.
var memoryTokens sync.Map

func storeToken(host, token string) error { memoryTokens.Store(host, token); return nil }

func loadToken(host string) string {
	if v, ok := memoryTokens.Load(host); ok {
		return v.(string)
	}
	return ""
}

func deleteToken(host string) error { memoryTokens.Delete(host); return nil }
