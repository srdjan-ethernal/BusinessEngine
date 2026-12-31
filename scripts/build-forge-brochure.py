"""Build the current six-page public product overview; no external services."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak

ROOT = Path(__file__).resolve().parent.parent
pdfmetrics.registerFont(TTFont('Forge', str(ROOT / 'server/fonts/Vera.ttf')))
pdfmetrics.registerFont(TTFont('ForgeBold', str(ROOT / 'server/fonts/VeraBd.ttf')))
pdfmetrics.registerFontFamily('Forge', normal='Forge', bold='ForgeBold')
PURPLE = colors.HexColor('#5146d8')
body = ParagraphStyle('Body', fontName='Forge', fontSize=11, leading=18, textColor=colors.HexColor('#40384c'), spaceAfter=13)
title = ParagraphStyle('Title', fontName='ForgeBold', fontSize=27, leading=34, textColor=PURPLE, spaceAfter=24)
label = ParagraphStyle('Label', parent=body, fontName='ForgeBold', fontSize=10, textColor=PURPLE, spaceAfter=13)

PAGES = [
 ('THE FORGE OPERATING MODEL', 'Build AI-first B2B ventures.', [
  'One focused path: a business problem, a proprietary domain AI system, LinkedIn explainer marketing, a paid pilot, and an annual subscription.',
  'Start small: 10 ideas, 6 go-to-market candidates, 4 LinkedIn market tests and 2 Sales finalists. Choose one plan when you want to develop only your own concrete idea.',
  '<b>Seven rules.</b> Business customers only. AI performs the core customer workflow. Every venture has a proprietary-model development and evidence record. Marketing uses LinkedIn posts with explainer videos. Sales begins with a paid pilot backed by pre-agreed success criteria. Pricing uses exactly three annual subscription tiers. Referral partners can earn 50% of the gross pilot price after guarantee closure.',
  'FORGE connects the brief, source research, business plans, AI role assessments, customer experiments, CRM, offers, pilot outcomes and decisions in a company workspace.',
  '<b>Evidence stays distinct.</b> A researched plan is not verified demand. AI scores are model perspectives. A planned model is not a deployed model. Accepted offers, recorded payments and successful pilots are different states.',
  'Explore the public simulation at https://5.222.85.53/demo/ or request access to a company workspace.'
 ]),
 ('01 / B2B OPPORTUNITY AND AI', 'Own the domain advantage.', [
  'Describe the business buyer, budget owner, problem, baseline and economic value. Industry remains free text; the target market defaults to Europe.',
  'Develop one founder idea or compare several AI-first B2B candidates. Source research, detailed analyses and selected AI reviewer perspectives support a decision; they do not establish product-market fit.',
  '<b>Proprietary can mean domain AI.</b> A venture may own a domain corpus, retrieval and inference pipeline, configuration and evaluation suite while licensing its foundation model. RAG does not imply training or ownership of base-model weights.',
  'Alternatively, record an owned trained model or a fine-tuned model with appropriate adaptation and commercial rights.',
  '<b>Record the evidence.</b> Save a versioned artifact reference, actual development status, owner, model licence or ownership evidence, domain/training-data rights and an evaluation report with a baseline and measured result.',
  'Model readiness is an explicit owner attestation. FORGE does not independently certify a repository, benchmark result, ownership claim or legal right. Paid-pilot entry remains blocked until the required evidence is recorded.'
 ]),
 ('02 / LINKEDIN EXPLAINER MARKETING', 'Explain the workflow. Show the value.', [
  'LinkedIn is the sole marketing distribution network. A website remains the conversion destination: keep an existing site or prepare a reviewed landing page.',
  'Prepare LinkedIn copy with a concrete business problem, the AI-first workflow, evidence boundaries and a paid-pilot conversation as the next step.',
  '<b>Every post includes an explainer video.</b> Production scripts describe shots, narration, captions and a business call to action. Connected Postiz generation can prepare a clip; a script or generation request is not a finished video.',
  'Watch the actual attached video. Review the exact caption, script, claims and AI disclosure, then explicitly approve that version before scheduling. Editing content or replacing the video invalidates its approval.',
  'Scheduled dispatch rechecks the current approval and campaign state. Historical posts from other networks retain their records; they are not authorization for new cross-network publishing.',
  'Business enquiries flow through the connected form into Marketing qualification and the Sales pipeline. A company name is required for the B2B enquiry path. Publishing, provider generation and email still require their configured accounts and approvals.'
 ]),
 ('03 / PAID PILOT AND GUARANTEE', 'Agree the test before payment.', [
  'Start Sales with a separately priced B2B pilot. Record the buyer company and contact, candidate, scope, delivery duration, assessment/claim window and reference to the agreement.',
  '<b>Make success measurable.</b> Each agreed criterion retains a metric, baseline, target and measurement method. Pilot records freeze these terms and the annual tier prices used in that offer.',
  'Create a quotation draft in the existing Sales workspace. Review the recipient and full message sequence before activating connected email delivery. Creating a draft does not send it or charge the buyer.',
  'Record the full payment only after it is actually received. Record delivery start, then assess every pre-agreed criterion using measured evidence.',
  '<b>Criteria-based money-back obligation.</b> If an agreed success criterion is not met, the workflow opens a full gross-price refund obligation. A received guarantee claim also holds the commercial outcome for resolution.',
  'A refund record documents a transfer completed elsewhere. It does not move money. A successful pilot can be guarantee-closed only after the assessment/claim deadline, without an unresolved claim or refund.'
 ]),
 ('04 / THREE ANNUAL TIERS', 'Convert demonstrated value into a yearly offer.', [
  'Define exactly three distinct annual subscription levels: Starter, Growth and Enterprise. Set their annual prices, included scope, usage limits and service level for each venture.',
  'The tiers must have increasing annual prices. FORGE does not invent a public tariff for your business, offer a monthly subscription or automatically activate recurring billing.',
  'A successful, fully paid pilot whose guarantee is closed unlocks a draft annual subscription offer using one of the three frozen tiers.',
  '<b>Keep planning and actuals separate.</b> The financial workspace models explicit assumptions, costs and cash. Sales receipt records are owner-entered ledger observations. Neither is an imported bank statement, a guarantee of revenue or a full accounting system.',
  'Tax treatment, service start, renewal provisions and the final agreement require review in the actual commercial process. A quotation is not an automatic charge, subscription activation or customer acceptance.',
  'Versioned project context and decision records preserve why a team selected an offer, what evidence it reviewed and what remains uncertain.'
 ]),
 ('05 / REFERRAL NETWORK AND CONTROL', 'Reward completed value, not open obligations.', [
  'Register a B2B referral partner and link that partner to a pilot before its commercial outcome. Direct pilots can remain unassigned.',
  '<b>Referral share: 50% of the gross pilot price.</b> Eligibility requires full pilot payment, successful completion and guarantee closure, with no refund or unresolved claim. The amount is rounded to the nearest cent, with half cents rounded up.',
  'A failed or refunded pilot never makes the commission eligible. A duplicate payout record is rejected. Actual partner transfers happen outside FORGE; the ledger records their references and amounts.',
  '<b>Company scope and retained history.</b> Models, partners, pilots and ledger events use the existing authenticated company workspace. Archived projects retain read/export access while new changes remain blocked.',
  'Historical projects can keep their existing research and contracts. Create a separate FORGE version for the new rules rather than silently relabelling old outputs or authorizing old content for new publishing.',
  'JSON export retains the operating model, pilot terms and event history. No real customer results, proprietary model ownership, payment processing or legal approval is implied by sample data or this overview.'
 ])
]

def page_frame(c, doc):
    width, height = A4
    c.setFillColor(PURPLE)
    c.rect(0, height - 13, width, 13, fill=1, stroke=0)
    c.setFont('ForgeBold', 11)
    c.drawString(48, height - 43, 'FORGE / BusinessEngine')
    c.setStrokeColor(colors.HexColor('#dfd9ed'))
    c.line(48, 48, width - 48, 48)
    c.setFont('Forge', 8)
    c.setFillColor(colors.HexColor('#756d82'))
    c.drawString(48, 31, 'AI-first B2B | Product overview | Owner-reviewed evidence and commercial terms')
    c.drawRightString(width - 48, 31, f'{doc.page} / 6')

if __name__ == '__main__':
    output = ROOT / 'downloads/FORGE-Product-Brochure.pdf'
    doc = SimpleDocTemplate(str(output), pagesize=A4, leftMargin=48, rightMargin=48, topMargin=79, bottomMargin=65, title='FORGE - AI-first B2B operating model', author='FORGE BusinessEngine')
    story = []
    for i, (kicker, heading, paragraphs) in enumerate(PAGES):
        if i:
            story.append(PageBreak())
        story.extend([Paragraph(kicker, label), Paragraph(heading, title), Spacer(1, 6)])
        story.extend(Paragraph(text, body) for text in paragraphs)
    doc.build(story, onFirstPage=page_frame, onLaterPages=page_frame)
    from pypdf import PdfReader
    assert len(PdfReader(output).pages) == 6, 'Overview must retain its advertised six-page format.'
    print(f'Built {output.name}: 6 pages')
