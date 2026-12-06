# Live demo on Oracle Cloud (Always Free)

A public, **read-only** DriftWatch with the demo data, on an Oracle Cloud
Always Free virtual machine, served over HTTPS at your own address.

What runs on the server: the normal stack (`docker-compose.yml`) plus Caddy
(`compose.demo.yml`, `Caddyfile`). Caddy is the only thing reachable from the
internet. It gets an HTTPS certificate by itself, and lets only `GET` and
`HEAD` requests through: anything that would change data gets
`403 read-only-demo`. The demo data is loaded from inside the server
(`docker compose exec analytics python -m driftwatch_analytics.demo`), never
through the public address.

DriftWatch has no authentication yet
([#16](https://github.com/lakshaydevoo-arch/DriftWatch/issues/16)). The
read-only gateway is what makes a public demo safe: do not publish the
dashboard's port (8080) or remove the gateway.

## What you need

- An Oracle Cloud account. Sign-up asks for a card to verify identity;
  Always Free resources are not charged.
- An address for the demo, pointing at the server (step 3): your own domain
  (best on a resume), a free [DuckDNS](https://www.duckdns.org) name, or no
  sign-up at all with `<ip-with-dashes>.sslip.io`.
- An SSH key on your computer (`ls ~/.ssh/id_ed25519.pub`; create one with
  `ssh-keygen -t ed25519` if missing).

## 1. Create the server

In the Oracle Cloud console: **Compute → Instances → Create instance**.

| Setting | Value |
|---------|-------|
| Image | Canonical **Ubuntu 24.04** |
| Shape | **Ampere** `VM.Standard.A1.Flex`, 2 OCPUs, 12 GB memory (Always Free allows up to 4 OCPUs and 24 GB in total) |
| Networking | Create a new virtual cloud network with a public subnet; **assign a public IPv4 address** |
| SSH keys | Paste your public key (`~/.ssh/id_ed25519.pub`) |
| Boot volume | The default (about 47 GB) is enough |

If creation fails with "Out of capacity", try another availability domain
or try again later; Ampere capacity in some regions is scarce.

Note the instance's **public IP address**.

## 2. Open ports 80 and 443

Two firewalls must allow the traffic.

**Oracle's network:** open the instance's subnet → its **security list** →
**Add ingress rules**: source `0.0.0.0/0`, TCP, destination port `80`; the
same for `443`; and UDP `443` (HTTP/3, optional).

**The server's own firewall:** Oracle's Ubuntu images reject new incoming
connections except SSH. Log in (`ssh ubuntu@<ip>`) and allow the two ports:

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

## 3. Point the address at the server

- **Own domain:** add a DNS `A` record for, e.g., `driftwatch.example.com`
  with the server's IP.
- **DuckDNS:** create a subdomain and set its IP to the server's.
- **sslip.io:** nothing to set up: for IP `203.0.113.7` the address is
  `203-0-113-7.sslip.io`.

Wait until `ping <your-address>` shows the server's IP.

## 4. Install Docker on the server

Docker's own packages (see Docker's "Install Docker Engine on Ubuntu" guide
for details):

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker ubuntu
```

Log out and back in, then check: `docker compose version`.

## 5. Copy DriftWatch to the server

From the repository on **your computer** (copies the committed files only;
no GitHub access needed on the server):

```bash
git archive --format=tar HEAD | ssh ubuntu@<ip> 'mkdir -p ~/driftwatch && tar -x -C ~/driftwatch'
```

## 6. Configure and start

On the server:

```bash
cd ~/driftwatch
cp .env.example .env
```

In `.env`, set `POSTGRES_PASSWORD` (e.g. the output of
`openssl rand -hex 24`) and `DRIFTWATCH_DEMO_DOMAIN` (your address from
step 3, without `https://`). Then:

```bash
docker compose -f docker-compose.yml -f deploy/demo/compose.demo.yml up -d --build --wait
docker compose exec analytics python -m driftwatch_analytics.demo
```

The first build takes several minutes. The second command loads the demo
models and prints what each week contains.

## 7. Check it

- Open `https://<your-address>`: the models list with `credit-risk` and
  `delivery-time`.
- Writes are refused:
  `curl -X POST https://<your-address>/api/v1/models` returns `403` with
  `read-only-demo`.
- If the certificate fails, Caddy says why:
  `docker compose -f docker-compose.yml -f deploy/demo/compose.demo.yml logs caddy`
  (usually the address does not point at the server yet, or port 80 is
  closed).

## Day to day

Use both files in every command (or `export COMPOSE_FILE=docker-compose.yml:deploy/demo/compose.demo.yml`
once per shell, then plain `docker compose ...`).

| Task | Command |
|------|---------|
| Status | `docker compose ps` |
| Logs | `docker compose logs -f caddy` (or `backend`, ...) |
| Update to a new version | copy the code again (step 5), then `docker compose up -d --build --wait` |
| Reset the demo data | `docker compose down`, `docker volume rm driftwatch_db-data driftwatch_datasets`, `docker compose up -d --wait`, then the demo command again |
| Stop | `docker compose down` |

Do not use `docker compose down --volumes` for a reset: it also deletes
Caddy's certificates, and Let's Encrypt limits how often they can be issued.

## Things to know

- **Idle instances:** Oracle may reclaim an Always Free instance that stays
  almost idle for 7 days. A demo that gets few visitors can look idle.
  Upgrading the account to Pay As You Go keeps Always Free resources free
  and exempts them from this.
- **Everything is public and read-only.** Visitors can browse every model
  and run; they cannot upload, create or change anything.
- **No rate limiting:** Caddy passes reads through as they come. The demo
  data is small, and reads are cheap.
- **Updates:** Ubuntu installs security updates automatically; rebuild the
  images now and then (`up -d --build`) to pick up updated base images when
  the Dockerfiles' pinned digests are bumped.
