//go:build windows

package app

import (
	"errors"

	"github.com/danieljoos/wincred"
)

// Tokens live in the Windows Credential Manager, protected by the user's
// Windows account. They are never written to the data directory.
func credentialName(host string) string { return "OKF Studio:" + host }

func storeToken(host, token string) error {
	cred := wincred.NewGenericCredential(credentialName(host))
	cred.UserName = "okf-studio"
	cred.CredentialBlob = []byte(token)
	cred.Persist = wincred.PersistLocalMachine
	return cred.Write()
}

func loadToken(host string) string {
	cred, err := wincred.GetGenericCredential(credentialName(host))
	if err != nil || cred == nil {
		return ""
	}
	return string(cred.CredentialBlob)
}

func deleteToken(host string) error {
	cred, err := wincred.GetGenericCredential(credentialName(host))
	if errors.Is(err, wincred.ErrElementNotFound) || cred == nil {
		return nil
	}
	if err != nil {
		return err
	}
	return cred.Delete()
}
