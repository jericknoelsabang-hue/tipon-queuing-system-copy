# Online recruitment and office check-in

1. Applicant completes `online.html` and uploads requirements.
2. Submit saves the application and assigns an `OLNH-######` or `OLRH-######` number immediately. Retrying the same application session returns the same number.
3. The confirmation shows **Your queue number**, with instructions to screenshot it and scan the office queuing QR on arrival. No conversation or appointment booking is required.
4. The office QR opens `join.html`. Under **Already applied online?**, the applicant enters the full number and presses **Done**.
5. The backend creates one waiting ticket marked prechecked. It appears in **Done Pre-check** and is removed from **Online Queue**. Repeated check-ins do not duplicate the ticket. Already served historical numbers cannot create a new ticket.
6. **Online Queue → View** opens only uploaded requirements. Each file has **View** (in-page preview) and **Download**.
7. **Completed Queue → Documents → Upload** lets an authorized recruiter add PDF/JPEG documents. Files remain private and are associated with the applicant ticket.

## Deployment

Deploy `apps-script/Online.gs` and `apps-script/OnlinePage.html` to both existing public and staff Apps Script deployments, keeping their URLs and access settings unchanged. The live PDF-template improvements are retained in `Online.gs`.

Run `migrateOnlineQueueNumbers` as an authorized recruiter once for earlier Review/Ready to book applications. Existing queue numbers and submitted answers are preserved.

## Verification

Run `node --test tests/*.test.cjs`. Backend tests cover immediate numbering, same-session retry, office check-in, duplicate prevention, historical completion, invalid queue numbers, recruiter authorization, and per-applicant document isolation.
