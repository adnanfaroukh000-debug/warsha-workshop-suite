"""Send a Maktabi monitoring alert to the workshop owner's mailbox."""
from email.message import EmailMessage
import os
import smtplib
import ssl
import sys

OWNER = "adnan.faroukh000@gmail.com"


def notification(sender, event, total=1):
    subjects = {
        "test": "اختبار تنبيهات مكتبي",
        "incident": "مكتبي — تنبيه تشغيل",
        "alert": "مكتبي — تنبيهات جديدة للمالك",
    }
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = OWNER
    msg["Subject"] = subjects[event]
    msg.set_content(
        "هذه رسالة اختبار لوصول تنبيهات مكتبي إلى المالك."
        if event == "test" else
        f"عدد التنبيهات الجديدة في صندوق المالك: {total}. افتح تنبيهات المالك في المعاينة المشتركة للاطلاع عليها."
        if event == "alert" else
        "رصدت مراقبة مكتبي عطلاً أو بطئًا أو تعذّر إكمال الفحص. راجع سجل المراقبة لمعرفة العملية والوقت."
    )
    return msg


def deliver(event, total=1):
    host = os.environ["WARSHA_OWNER_SMTP_HOST"]
    user = os.environ["WARSHA_OWNER_SMTP_USER"]
    password = os.environ["WARSHA_OWNER_SMTP_PASSWORD"]
    with smtplib.SMTP_SSL(host, int(os.getenv("WARSHA_OWNER_SMTP_PORT") or "465"),
                          timeout=12, context=ssl.create_default_context()) as smtp:
        smtp.login(user, password)
        refused = smtp.send_message(notification(user, event, total))
        if refused:
            raise RuntimeError("Owner delivery was declined")


if __name__ == "__main__":
    try:
        deliver(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 1)
    except (KeyError, ValueError, OSError, RuntimeError, smtplib.SMTPException):
        sys.exit("Owner mail delivery failed. Check SMTP configuration and delivery logs.")
    print("Owner alert accepted by the mail server.")
