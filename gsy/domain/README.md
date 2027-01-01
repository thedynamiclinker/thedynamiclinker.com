# Go Stroke Yourself

[Deploy the domain on Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/thedynamiclinker/thedynamiclinker.com/tree/master/gsy/domain)

Use the account that owns **gostrokeyourself.com**. Leave the Worker name as **go-stroke-yourself-domain**. If Cloudflare reports an existing record or another Worker on this hostname, check that assignment before proceeding.

This folder contains only the gateway for the registered address. It forwards the site and account requests to the [live app](https://stroke.thedynamiclinker.com/) and keeps the same database. App updates take effect without redeploying this gateway. No Stripe or database credentials are needed here.

After deployment open [the site](https://gostrokeyourself.com/) and [the public check](https://gostrokeyourself.com/api/config). The latter should show that accounts and billing are available.
