---
title: Basel Briefing blocks in Bajour’s newsletter editor
lead: Bajour’s newsletter editor has a new “Basel Briefing” category with Basler*in des Tages, Das Nützliche zum Schluss, short news, question of the day, its result, municipality news and ads. You create and edit their articles right in the newsletter.
actionRequired: false
---

The blocks are in the **Basel Briefing** category. They are styled like the
Basel Briefing.

**Basler\*in des Tages** and **Das Nützliche zum Schluss** each show a pending
article with the tag of the same name. If there is none, the block is a
placeholder. Fill in the name or title, image and text on the right, and
**Create article** creates it. It goes live at 6 am. Once the article exists,
you edit its title, kicker, text and image in the same fields. You can
replace an image, upload one, or change its credit with the pencil.
**Save to the article** writes the changes into the real article and keeps
the time it goes live. For Das Nützliche zum Schluss you also enter the
caption and the label of the pink button. The button label belongs to the
newsletter only.

**Short news** takes in every “Kurz-News” published or scheduled since 6 am.
You can hide each one (it is then left out of the newsletter), move it and
reword it. Changes apply to the newsletter only; the article on the website
stays as it was. A short news written in the newsletter can be saved as an
article of its own with the tag “Kurz-News”, going live at 4 am. **Load new
short news since 6 am** adds what has appeared since.

**Question of the day** takes in the question, its context and the answers
if a new one appeared since 6 am. The article’s image takes the place of the
question, linked to the article, and the question becomes its alt text. Each
answer is a button that votes in one click. You can adapt the texts for the newsletter; the poll and the article
stay unchanged.

**Question of the day: result** fetches from Sokrates the result of the
previous day’s question written for this issue: the chart on top, the
paragraph below. You can adapt the text for the newsletter. Through
Mailchimp’s dynamic content the box only goes to subscribers who took part,
that is whose FDT merge field holds the slug of the question’s article. The
editor sets the condition «FDT is <slug>» for this. Without a condition the
box is not sent.

**Municipality news** holds one box per municipality. Through Mailchimp’s
dynamic content, each box goes only to subscribers whose PLZ merge field
holds one of its postcodes. You edit texts and postcodes in the block, and
they are saved in the newsletter only. You can collapse the block in the
editor and move it as a whole. It is always sent in full. Suggestions for the
texts: **Load suggestions** takes the reports the newsroom ticked in the
Dorfkönig into the boxes of their municipalities. Each report’s review status
is shown as a hint. If you already wrote a box yourself, the editor asks
before overwriting it.

Each municipality box looks as in the Basel Briefing so far, without a
dividing line above it: «News aus …» in the municipality’s colour with its
coat of arms beside it, linked to Bajour’s page on the municipality, then one
bullet per report and a closing line with three small coats of arms. The block
holds every municipality the Dorfkönig offers, currently Aesch, Allschwil,
Arlesheim, Binningen, Bottmingen, Münchenstein, Muttenz, Pratteln, Reinach and
Riehen. When the Dorfkönig adds a municipality, it gets a box of its own. The
postcodes come from the Dorfkönig; when it sends some, they replace the box’s,
otherwise the ones entered stay. A box without postcodes is not sent; you can
add them by hand in the block. The editor looks up the coat of arms in
Mailchimp by the municipality’s name for every box without one, including one
added by hand. If it finds none, it points that out and you can enter the
image URL yourself. When an issue is created, the editor already fills the
day’s reports into the boxes. A duplicated issue does not take over the old
day’s reports; boxes written by hand stay.

**Bajour articles of the day** shows the articles since the last issue as
teasers, two a row, stacked on a phone. When you insert it, the list holds
every article published since 6:00 on the day of the last issue or going live
by 6:00 on the day of this one. The Briefing’s own rubrics are unticked. You
can untick articles, change their order, catch up on later ones with
**Reload** and add further articles. Title, image and lead are read from the
article when the issue is sent.

**Weather logo** shows the Bajour logo with the weather above the j: sun,
sun and clouds, clouds, rain, snow or thunderstorm. When you insert it, the
editor fetches MeteoSwiss’ forecast for Basel on the day of the issue and picks
the matching logo. The alt text names the logo, the weekday, the weather and
the temperatures. You can change the logo and the alt text. **Reload forecast**
fetches the latest forecast.

**Greeting** sets «Guten Morgen» with the subscriber’s first name, beside it
the author’s photo, linked to the author page. You pick the author from the
list. The editor fills in the photo and the link, and you can change both. You
write the text beside the photo in the block. Once the duty roster is
connected, the editor fills in the issue’s author itself.

**Ads** are put in by the editor as soon as an issue is created, one per
booked ad, in the order the ad system gives. When an issue is duplicated, the
new day’s ads take the old ones’ places; the previous day’s ads never come
along. You move the ads and drag the other blocks between them. You correct a
typo right in the block, for the newsletter only. **Load ads** fetches the
latest state; an unchanged ad keeps your corrections. The images are stored in
Mailchimp’s file manager. If the ad system cannot be reached, the newsletter
has a free ad place, which you fill in by hand; **Copy image to Mailchimp**
stores its image. A free place is not sent. The ad system can show advertisers
the same rendering as a preview: the newsletter draws it for it.

The blocks are only available in Bajour’s editor.

**Templates** are available in every newsletter editor. In the overview you
switch between **Issues** and **Templates**. A template such as «Basel
Briefing», «FCB-Briefing», «Fasnacht-Briefing» or «Inside-Mail» is created
with **New template** and designed in the normal editor with the blocks every
issue of that format has. **Save as template** turns an issue into a template
and leaves the date out of its name. Whatever belongs to one day stays in
place, empty: ad places, Gemeinde boxes, weather logo, greeting, short news,
articles of the day and the result of the question of the day. When you
create an issue, you pick the template, and the title is suggested with the
issue’s date. The issue takes the template’s blocks without any earlier day’s
content, the editor puts in the day’s ads and Gemeinde news and fills in the
rest of the day’s content when the issue is first opened. What you save in
the template itself stays there. Templates are never sent to Mailchimp. Every
medium has its own templates.

**Subject and sender** are in the settings of every issue. The subject is
the subject line in the inbox. Left empty, the title is used as before. The
editor counts a number after # onwards: if the template says “Basel Briefing
#1747: ”, every new issue starts with the next free number, and you go on
writing after it. The same holds when you duplicate an issue; the rest of
its subject is not copied. The sender is the name shown in the inbox.
“{Vorname}” in it stands for the first name of the person in the greeting:
“{Vorname} von Bajour.ch” becomes “David von Bajour.ch”. Left empty, the
default sender of the Mailchimp audience is used. Set in a template, every
issue made from it takes it over. The title of a new issue is suggested as
“2026-12-15 Basel Briefing”, the day of the issue first. It is also the
internal name of the draft in Mailchimp. All of this exists in every
newsletter editor.
