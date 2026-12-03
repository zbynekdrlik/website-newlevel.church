import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

import configure_email_dns as dns


class EmailDnsTest(unittest.TestCase):
    def setUp(self):
        self.dmarc = {"type": "TXT", "name": dns.DMARC_NAME, "content": "v=DMARC1; p=none", "ttl": 1}
        self.forge = dns.forge_record("forge", "dns.example.test.")
        self.zone = [{"name": dns.ZONE, "id": "test-zone", "status": "active"}]

    def configure(self, existing, apply):
        api = self.enterContext(patch.object(dns, "cloudflare", side_effect=[self.zone, *existing, {}]))
        with redirect_stdout(io.StringIO()):
            dns.configure("test", [self.dmarc, self.forge], apply)
        return [call.args[2] for call in api.call_args_list if len(call.args) == 3]

    def test_zone_id_uses_dns_access_without_listing_zones(self):
        zone_id = "1" * 32
        path = f"/zones/{zone_id}/dns_records"
        with patch.object(dns, "cloudflare", return_value=[{"name": dns.ZONE}]) as api:
            self.assertEqual(dns.records_path("test", zone_id), path)
            api.assert_called_once_with("test", path + "?name.exact=newlevel.church&per_page=1")

    def test_unconfirmed_zone_id_never_writes(self):
        for result in ([], [{"name": "example.org"}]):
            with self.subTest(result=result), patch.object(dns, "cloudflare", return_value=result) as api:
                with self.assertRaisesRegex(ValueError, "nepodarilo potvrdiť"):
                    dns.configure("test", [self.dmarc], True, "2" * 32)
                self.assertEqual(len(api.call_args.args), 2)
                self.assertEqual(api.call_count, 1)

    def test_missing_and_pending_zones_have_distinct_diagnostics(self):
        for zones, expected in (([], "--zone-id"), ([dict(self.zone[0], status="pending")], "pending")):
            with self.subTest(zones=zones), patch.object(dns, "cloudflare", return_value=zones):
                with self.assertRaisesRegex(ValueError, expected):
                    dns.configure("test", [self.dmarc], True)

    def test_preview_and_apply_only_missing_records(self):
        self.assertEqual(self.configure([[], []], False), [])
        self.assertEqual(self.configure([[], []], True), [{"posts": [self.dmarc, self.forge]}])
        self.assertIs(self.forge["proxied"], False)

    def test_preserves_current_policy_and_matching_forge_record(self):
        stronger = dict(self.dmarc, content='"v=DMARC1; p=reject; rua=mailto:reports@example.test"')
        self.assertEqual(self.configure([[stronger], [self.forge]], True), [])
        self.assertEqual(self.configure([[stronger], []], True), [{"posts": [self.forge]}])

    def test_conflict_prevents_the_entire_batch(self):
        conflict = dict(self.forge, proxied=True)
        with patch.object(dns, "cloudflare", side_effect=[self.zone, [], [conflict]]) as api:
            with redirect_stdout(io.StringIO()), self.assertRaises(ValueError):
                dns.configure("test", [self.dmarc, self.forge], True)
        self.assertTrue(all(len(call.args) == 2 for call in api.call_args_list))

    def test_forge_owner_and_target(self):
        self.assertEqual(dns.forge_record("FORGE.NEWLEVEL.CHURCH.", "DNS.EXAMPLE.TEST"), self.forge)
        for name, target in [("@", "a.example"), ("forge.elsewhere.test.", "a.example"),
                             ("forge", "https://a.example/path"), ("forge", "forge.newlevel.church")]:
            with self.subTest(name=name, target=target), self.assertRaises(ValueError):
                dns.forge_record(name, target)
