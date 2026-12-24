---
features: [code]
order: 3
---
# How do I sign in to GitHub?

apack signs in to GitHub on its own, as the OAuth app **apack**. Nothing else needs installing, and your Git settings aren't changed.

**To sign in:** open Settings → Code → GitHub and choose **Sign in to GitHub**. apack copies a short code and opens github.com/login/device in your browser: paste the code there and approve apack. Settings then shows the account you signed in as. The pull request panel does the same, and so does the offer to sign in after GitHub refused a push or a pull.

**What it is used for:**
- **Pull requests** — the pull request panel lists, opens, creates, merges and comments on the pull requests of a repository whose remote is on github.com.
- **Pushing and pulling over HTTPS** — Git uses the sign-in for github.com remotes it has no sign-in of its own for. It is handed to Git for each command and never written to your Git configuration. If Git already signs in to GitHub, through a credential helper or SSH, that sign-in is the one used.

**The access it asks for:** `repo` (your repositories and their pull requests, private ones included) and `workflow` (pushing a change to a repository's `.github/workflows`).

**If the panel says the sign-in lacks access to a repository:**
- **An organization that uses single sign-on** must have apack authorized for it: on github.com, under Settings → Applications → Authorized OAuth Apps → apack, grant access for that organization.
- **An organization that restricts OAuth apps** must approve apack. An owner of the organization can, or you can request it from the same page.
- **A repository GitHub says it can't find** is one the account you signed in as can't see.
- **A sign-in without the access that something needs** is replaced by a new one: sign out, sign in again, and approve all that apack asks for. If the panel says the same after that, your account isn't allowed to do this in that repository.

**To sign out:** choose **Sign out** in Settings → Code → GitHub. apack forgets the sign-in on this computer and has Git forget it too. The sign-in stays valid at GitHub until you revoke it there, under Settings → Applications → Authorized OAuth Apps.
