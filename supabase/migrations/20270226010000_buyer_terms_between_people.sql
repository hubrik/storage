-- Buyer terms for a shop where most things are sold by one person to another. The seller keeps the thing
-- at home and sends it, or a host keeps it for them, or we store it. The old text said that we store and
-- check everything. A lawyer has not checked this one either, so it stays a draft.
--
-- A published version never changes: this is the next one. A text that a lawyer checked is left alone.
insert into public.legal_documents (kind, version, title, body, draft)
select d.kind, d.version + 1, 'Buyer terms', $doc$These terms apply when you buy something in the STOR.IST shop. STOR.IST is run by [legal business name], [business mailing address]. In these terms, "we" and "us" mean STOR.IST. You can reach us through the Contact page.

## The short version
- You buy from the person who owns the thing, not from us. Most sellers are private people selling their own used things.
- Most things are at the seller's home, and the seller sends them to you. We have not seen those things.
- You pay through us. For a thing the seller sends, we hold the money until it has arrived, or until the time to report a problem has passed.
- If it does not come, or is not as described, tell us on your order page in time and you get your money back.
- You cannot return a thing just because you changed your mind, unless its page says that you can.

The full terms below are what counts.

## Who does what
- The seller owns the thing, or is allowed to sell it. The seller sets the price and describes it. The contract to buy it is between you and the seller.
- We run the shop. We take your payment for the seller, hold it, pay the seller and send refunds. Once you have paid us, you have paid the seller.
- A host is another STOR.IST user who stores things for other people at home or in a locker. Hosts are independent. They are not our employees, and they are not the seller unless they sell something of their own.
- We are responsible for what we do ourselves. The seller is responsible for the thing, its description and sending it.

## Where the thing is
The page of each thing says how you get it. There are three ways:
- Sent by its owner. The seller keeps it, packs it and sends it to you. It never comes to us, and we do not check it.
- Kept with a host. A host keeps it for the seller and hands it over or sends it for them. We do not check it. We only offer this where the page of the thing says so.
- Stored by us. We keep it, look at it before it goes in the shop, and hand it to you.

## Before you buy
- You must be 19 or older to buy. If you are younger, a parent or guardian has to buy it for you.
- Things are used unless the page says otherwise. Read the description and the condition, and look at every photo.
- For a thing with its owner or with a host, the description is the seller's own. For a thing we store, we describe the condition and the wear we can see. We do not test everything.
- There is one of each thing. If someone else pays a moment before you, or the seller changes or removes it before you pay, we refund you in full.

## Paying
- The page of each thing shows its price and what shipping costs. You see the total, with any tax, before you pay. Prices are in Canadian dollars.
- You pay by card through Stripe. We never see your full card number.
- Pay only through STOR.IST. Never pay a seller or a host directly. We cannot hold or refund money that did not go through us.

## If its owner sends it
- The seller sends it only within Canada, to the address you give when you pay. Check that address. If it is wrong, contact us at once.
- Your order page shows the last day to send it. If the seller has not marked it as sent by then, the order is cancelled and you get all your money back, shipping too.
- When it is sent, your order page says so, with the tracking number if the seller gave one.
- The seller carries the risk until it reaches you. If it is lost or damaged on the way, you do not pay for that.
- Open it and look it over when it comes. If it is fine, say so on your order page, and we pay the seller.
- If something is wrong, choose "Something is wrong" before the date on your order page. If you say nothing by then, we pay the seller.

## If a host has it
- The page of the thing says whether you collect it from the host or the host sends it. If the host sends it, the part above applies, and the host does the packing and sending for the seller.
- If you collect it, you get the address after you pay. It may be someone's home. Come at the time you booked, bring your order page, and treat the place and the people there with respect.
- Use the address only to collect your order. Do not share it or come back without an appointment.
- Look the thing over before you take it. If it is not as described, do not take it, and tell us on your order page or contact us.
- The host cannot change the price, take payment, or make promises for the seller or for us.
- If the host loses or damages it before you have it, you get your money back. The seller and the host settle the rest between them. You do not have to.

## If we store it
- You book a time to collect it after you pay. We send the address with your receipt.
- Bring your order page or your email, and look the thing over before you take it. If it is not as described, tell us then and we refund you.
- If you cannot make your time, pick another one on your order page.
- If you do not collect it, we contact you. If we cannot reach you, we may cancel the order and refund you.
- If the shop shows a return period, you can return the thing within it for a full refund. The period starts when you collect it. Bring it back in the condition you got it, to the place where you collected it.

## When something is wrong
You get your money back, with the shipping you paid, if the thing:
- does not come;
- is not the thing in the photos, or differs from its description in a way that matters;
- has damage or a fault that the page did not mention and that you could not have known about;
- was lost or damaged before it reached you;
- is recalled, counterfeit, stolen or not legal to sell.

This is how it works:
- Tell us on your order page what is wrong. Keep the thing, the packaging and photos of both until it is settled.
- The seller reads what you write and can refund you. If the seller does not agree, we look at what you both say and decide what happens to the money we hold. Nobody is paid until then.
- We may ask you to send the thing back before you are refunded. If the problem is one of those above, you do not pay for that. Do not send anything back before we tell you how.
- We refund the card you paid with. It takes 5 to 10 days to show.
- If the date has passed and the seller has been paid, contact us anyway. We will help you reach a solution with the seller, but we no longer hold the money.

Our decision is only about the money we hold. You and the seller can still go to the Civil Resolution Tribunal, a court or your bank.

## Changing your mind
- If the owner or a host sends the thing, you cannot cancel or return it because you changed your mind. Before it is sent, you can ask us, and the seller may agree to cancel.
- If we store the thing, you can cancel before you collect it. After that, the return period applies, if there is one.
- The law may give you other rights to cancel, for example when something you bought from a business is not delivered in time. Those rights stay.

## What the seller promises, and what not
- The seller promises that they may sell the thing, that nobody else has a claim on it, and that it matches its description and photos.
- Beyond that, used things are sold as they are. As far as the law allows, there is no other warranty or condition, from the seller, the host or us, about quality, fitness for a purpose or how long it will last. This includes warranties and conditions that the law would otherwise add.
- Most sellers are not businesses, so some consumer protection laws may not apply to what they sell. A seller who is a business has every duty that the law gives a business.

## Safety
- Sellers may not sell things that are recalled, banned or unsafe. We take down what we find, but we do not check each thing.
- Before you use it, look for recalls on the Government of Canada's recalls website. Take extra care with things for babies and children, car seats, helmets, climbing gear, and anything electrical or that burns fuel.
- If you find a safety problem, stop using the thing and tell us, so that we can warn others.

## Your information
- A seller who sends your order gets your name and delivery address, and reads what you write about a problem. A host who hands over or sends your order gets what they need for that, and no more.
- They may use it only for your order. We do not give anyone your card details.
- We do not show you the seller's name in the shop. If you need it to make a claim, ask us. We give it when the law allows or requires it.
- Our privacy policy says more.

## Fair use
- Be honest about problems, and civil to sellers and hosts. Do not use the shop to commit fraud or to harass anyone.
- We may cancel and refund an order, or refuse orders from someone, if we have good reason to think that the law or these terms are being broken. We tell you why, unless the law or someone's safety prevents it.
- You are free to say what you think of the thing, the seller, the host and us.

## What we are responsible for
- We are responsible for running the shop with reasonable care, for the money we hold, for the refunds we promise here, and for things while we store them.
- We do not own the things. As far as the law allows, we are not responsible for what a seller or a host does or fails to do. This does not change the refunds promised here.

## Law and changes
- The laws of British Columbia and Canada apply, along with any consumer protection law of the place where you live that cannot be set aside.
- Nothing here takes away rights that the law gives you, against the seller, the host or us.
- The terms in force on the day you buy apply to that order. A later version does not change it. Keep a copy.$doc$, true
from public.legal_documents d
where d.kind = 'buyer_terms' and d.draft
  and d.version = (select max(l.version) from public.legal_documents l where l.kind = 'buyer_terms');
