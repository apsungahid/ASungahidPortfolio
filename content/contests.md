# Photo contests

Contests listed below are added to the admin's Contests tab when the site starts (after a deploy, or
`npm run dev` / `npm start`). A contest that is already listed is updated (matched by its heading, or by
its link); your own status, result and notes are never changed, and nothing is ever deleted from here.

Write one section per contest, starting with "## " and the contest's name, like this (without the
indent):

    ## Official contest name
    - Organiser: Who runs it
    - Link: https://link-to-the-official-contest-page
    - Scope: International
    - Opens: 2027-01-05
    - Deadline: 2027-02-28
    - Entry fee: Free
    - Categories: Wildlife, Landscape
    - Prizes: Main prizes
    - Eligibility: Who can enter
    - Details: Anything else worth knowing

Dates are YYYY-MM-DD. Scope is Local or International. A contest needs its heading and at least one
"- Field:" line; headings without any (like this file's title) are skipped. "###" headings work too.

