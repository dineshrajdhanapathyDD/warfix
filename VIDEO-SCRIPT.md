# 3-minute video script (target 2:45)

Record the screen and your voice. No music. Do not show third-party logos or copyrighted material.

| Time | Show | Say |
|---|---|---|
| 0:00-0:15 | `screenshots/01-before-api-live.png`, then the repo tree | "This is a notes API on AWS: API Gateway, Lambda, DynamoDB. I asked an agent to review it with the Well-Architected Review skill from Agent Toolkit." |
| 0:15-0:40 | Kiro chat: the prompt "Use the Well-Architected Review skill of Agent Toolkit to review this project, Security pillar." Show the skill loading and the live framework fetch | "Not a general review. The actual skill, which pulls the current framework from the AWS docs and checks all 52 Security best practices." |
| 0:40-1:10 | `reports/wa-review-before.md`, scroll to H1; then `lib/warfix-stack.ts` lines 69-79 | "One High finding. The deploy role has IAMFullAccess plus three other FullAccess policies. That means anything running as this role can create an admin." |
| 1:10-1:40 | `screenshots/02-before-scorecard-escalation-succeeds.png` (or run `scripts/scorecard.ps1 -Label before` live from a saved recording) | "I did not take the review's word for it. I wrote a test first. Before the fix, the role created an admin user. Score 2 out of 3." |
| 1:40-2:10 | `cdk-diff-after.txt`: four policies removed, scoped policy and permissions boundary added | "One change. Remove the four FullAccess policies, scope the role to this one function, table and API, and add a permissions boundary that denies IAM writes. The function, table and API are untouched." |
| 2:10-2:35 | `screenshots/03-after-scorecard-escalation-denied.png` | "Same script, unchanged. Creating the admin user now fails with AccessDenied. Deploying new code still works. The API is healthy. Score 3 out of 3." |
| 2:35-2:50 | `reports/wa-review-after-full.md` totals (full second run) | "High findings went from one to zero. The review found it, a test proved it, and the fix closed it. Code and write-up are linked below." |

Upload to YouTube or Vimeo as public. Paste the link into the submission.
