"""Exercise the owner email path using a local mail transport double."""
import os
import runpy
import smtplib
import unittest
from pathlib import Path
from unittest.mock import patch

module = runpy.run_path(str(Path(__file__).with_name("notify-owner.py")))


class OwnerMail(unittest.TestCase):
    @patch.dict(os.environ, {
        "WARSHA_OWNER_SMTP_HOST": "localhost",
        "WARSHA_OWNER_SMTP_USER": "training@localhost",
        "WARSHA_OWNER_SMTP_PASSWORD": "fixture",
    })
    @patch("smtplib.SMTP_SSL")
    def test_delivery_and_refusal(self, transport):
        smtp = transport.return_value.__enter__.return_value
        smtp.send_message.return_value = {}
        module["deliver"]("alert", 3)
        msg = smtp.send_message.call_args.args[0]
        self.assertEqual(msg["To"], "adnan.faroukh000@gmail.com")
        self.assertIn("3", msg.get_content())
        smtp.send_message.return_value = {msg["To"]: (550, b"refused")}
        with self.assertRaises(RuntimeError):
            module["deliver"]("incident")
        smtp.send_message.side_effect = smtplib.SMTPServerDisconnected()
        with self.assertRaises(smtplib.SMTPException):
            module["deliver"]("test")


if __name__ == "__main__":
    unittest.main()
