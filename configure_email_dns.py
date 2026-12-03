"""Priprav alebo pridaj DNS záznamy pre odosielanie cez Resend."""

import argparse
import getpass
import json
import os
import re
import sys
from http.client import HTTPException, HTTPSConnection
from pathlib import Path
from urllib.parse import urlencode

from inspect_cloudflare import load_env

ZONE = "newlevel.church"
DMARC_NAME = "_dmarc." + ZONE


def cloudflare(token, path, payload=None):
    connection = HTTPSConnection("api.cloudflare.com", timeout=20)
    try:
        connection.request(
            "GET" if payload is None else "POST",
            "/client/v4" + path,
            body=None if payload is None else json.dumps(payload),
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        )
        response = connection.getresponse()
        data = json.load(response)
        if response.status >= 400 or not data.get("success"):
            errors = ", ".join(str(error.get("code")) for error in data.get("errors", []))
            message = f"Cloudflare HTTP {response.status} (kód {errors}) pri {path.split('?')[0]}."
            if response.status in (401, 403):
                if path.startswith("/zones?"):
                    message += " Na vyhľadanie domény treba Zone Read. Ak poznáš Zone ID, použi --zone-id."
                else:
                    message += f" Over platnosť tokenu a jeho DNS oprávnenia pre {ZONE}."
            raise ValueError(message)
        return data["result"]
    finally:
        connection.close()


def forge_record(name, target):
    name = name.strip().lower()
    target = target.strip().lower().removesuffix(".")
    absolute = name.endswith(".")
    name = name.removesuffix(".")
    if not absolute and name != ZONE and not name.endswith("." + ZONE):
        name += "." + ZONE
    label = r"[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?"
    for host in (name, target):
        if (len(host) > 253 or "." not in host
                or not all(re.fullmatch(label, part) for part in host.split("."))):
            raise ValueError("Skopíruj názov a cieľ CNAME z Resendu ako DNS mená bez https://.")
    if not name.endswith("." + ZONE) or name == DMARC_NAME or target == name:
        raise ValueError(f"Forge potrebuje vlastný názov pod {ZONE} a samostatný cieľ.")
    return {"type": "CNAME", "name": name, "content": target, "proxied": False, "ttl": 1}


def needs_create(record, existing):
    if not existing:
        return True
    if len(existing) == 1 and existing[0]["type"] == record["type"]:
        current = existing[0]
        if record["type"] == "CNAME":
            if current["content"].lower().rstrip(".") == record["content"] and not current["proxied"]:
                return False
        else:
            # Cloudflare may return TXT content as one or more quoted chunks.
            content = current["content"].strip().replace('" "', '').strip('"')
            if re.match(r"^v=DMARC1\s*;\s*p=(none|quarantine|reject)\s*(;|$)", content, re.I):
                print(f"Existujúca politika DMARC ostáva zachovaná: {content}")
                return False
    raise ValueError(f"Na {record['name']} už je odlišný DNS záznam. Skontroluj ho v Cloudflare.")


def records_path(token, zone_id):
    if zone_id is not None:
        if not re.fullmatch(r"[a-fA-F0-9]{32}", zone_id):
            raise ValueError("Zone ID musí mať 32 hexadecimálnych znakov.")
        path = f"/zones/{zone_id}/dns_records"
        # This live site has an apex record. Confirm the pasted ID against that
        # record using DNS access alone before allowing writes in the zone.
        apex = cloudflare(token, path + "?" + urlencode({"name.exact": ZONE, "per_page": 1}))
        if not apex or apex[0]["name"].lower() != ZONE:
            raise ValueError(f"Toto Zone ID sa nepodarilo potvrdiť podľa DNS záznamu {ZONE}. "
                             "Skopíruj Zone ID z prehľadu tejto domény.")
        return path

    zones = cloudflare(token, "/zones?" + urlencode({"name": ZONE}))
    matches = [zone for zone in zones if zone["name"] == ZONE]
    if not matches:
        raise ValueError(f"Cloudflare pre tento token nevrátil doménu {ZONE}. "
                         "V účte, ktorý spravuje jej DNS, skopíruj Zone ID "
                         "a spusti skript s --zone-id.")
    active = [zone for zone in matches if zone["status"] == "active"]
    if not active:
        statuses = ", ".join(sorted({zone["status"] for zone in matches}))
        raise ValueError(f"Cloudflare vidí {ZONE} so stavom {statuses}. Skontroluj stav domény v prehľade.")
    if len(active) > 1:
        raise ValueError("Cloudflare vrátil viac aktívnych zón. Vyber konkrétnu pomocou --zone-id.")
    return f"/zones/{active[0]['id']}/dns_records"


def configure(token, records, apply, zone_id=None):
    path = records_path(token, zone_id)
    additions = []
    for record in records:
        # Two matches already require review; never need the rest of the zone.
        query = urlencode({"name.exact": record["name"], "per_page": 2})
        existing = cloudflare(token, path + "?" + query)
        if any(row["name"].lower() != record["name"] for row in existing):
            raise ValueError("Cloudflare vrátil záznam iného názvu.")
        if needs_create(record, existing):
            additions.append(record)
            print(f"Na pridanie: {record['type']} {record['name']} → {record['content']}")
        else:
            print(f"Už nastavené: {record['name']}")
    if not additions:
        print("DNS už obsahuje požadované nastavenia.")
    elif apply:
        cloudflare(token, path + "/batch", {"posts": additions})
        print("Cloudflare potvrdil vytvorenie DNS záznamov.")
    else:
        print("Iba náhľad. Na vykonanie spusti rovnaký príkaz s --apply.")


def read_token(ask):
    if not ask:
        token = os.environ.get("CFAT") or os.environ.get("CLOUDFLARE_API_TOKEN")
        env_file = Path(__file__).resolve().with_name(".env")
        if not token and env_file.is_file():
            load_env(env_file)
            token = os.environ.get("CFAT") or os.environ.get("CLOUDFLARE_API_TOKEN")
        if token:
            return token
    if not sys.stdin.isatty():
        raise ValueError("Na skrytý vstup použi terminál alebo nastav CFAT v prostredí.")
    token = getpass.getpass("Cloudflare API token (skrytý vstup): ").strip()
    if not token:
        raise ValueError("Chýba Cloudflare API token.")
    return token


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="zapísať chýbajúce záznamy")
    parser.add_argument("--forge", action="store_true", help="vyžiadať názov a cieľ Forge CNAME z Resendu")
    parser.add_argument("--ask-token", action="store_true", help="zadať token skryto pre toto spustenie")
    parser.add_argument("--zone-id", nargs="?", const="", metavar="ID",
                        help="použiť Zone ID z prehľadu domény; bez hodnoty ho skript vypýta")
    args = parser.parse_args()
    zone_id = args.zone_id
    if zone_id == "":
        zone_id = input(f"Zone ID z Cloudflare pre {ZONE}: ").strip()
    records = [{"type": "TXT", "name": DMARC_NAME, "content": "v=DMARC1; p=none", "ttl": 1}]
    if args.forge:
        print("V Resende otvor Domains → newlevel.church → Activate Resend Forge.")
        records.append(forge_record(input("CNAME Name: "), input("CNAME Target / Content: ")))
    configure(read_token(args.ask_token), records, args.apply, zone_id)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, EOFError, OSError, HTTPException) as error:
        sys.exit(f"Chyba: {error}")
