// Package sample holds three small OKF v0.3 knowledge bases, one per domain.
// The desktop app turns them into local repositories so that a person can try
// the whole flow, publishing included, without a network.
package sample

import "embed"

//go:embed catalog.json all:domains
var FS embed.FS
