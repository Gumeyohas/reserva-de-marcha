"""Gera PDFs fictícios no mesmo layout da fatura Nubank e do extrato Pluxee (para o teste de ponta a ponta)."""
import sys
from reportlab.pdfgen import canvas

destino = sys.argv[1] if len(sys.argv) > 1 else "/tmp"

c = canvas.Canvas(f"{destino}/fatura-ficticia.pdf")
y = 800
def linha(*cols, x=(40, 160, 260, 480)):
    global y
    for xi, t in zip(x, cols):
        c.drawString(xi, y, t)
    y -= 18
linha("FATURA 05 NOV 2026", "EMISSÃO E ENVIO 29 OUT 2026", x=(40, 300))
linha("Período vigente: 28 SET a 29 OUT")
linha("Nu Pagamentos S.A.")
linha("RESUMO DA FATURA ATUAL")
linha("Total a pagar", "R$ 721,37", x=(40, 480))
linha("TRANSAÇÕES", "DE 28 SET A 29 OUT", x=(40, 160))
linha("28 SET", "•••• 1234", "Zp *Loja Exemplo - Parcela 4/10", "R$ 231,39")
linha("03 OUT", "•••• 1234", "Mp *Aliexpress - Parcela 1/2", "R$ 103,96")
linha("11 OUT", "•••• 1234", "Mc Donald S", "R$ 100,00")
linha("23 OUT", "•••• 1234", "Fulana Exemplo", "R$ 21,26")
linha("23 OUT", "•••• 1234", "Fulana Exemplo", "R$ 21,26")
linha("09 OUT", "•••• 1234", "Anthropic* Claude Sub", "R$ 114,88")
linha("09 OUT", 'IOF de "Anthropic* Claude Sub"', "R$ 4,02", x=(40, 160, 480))
linha("12 OUT", "•••• 1234", "Zig*Nosso Parque Bar", "R$ 124,60")
linha("01 OUT", "Pagamento em 01 OUT", "−R$ 3.709,61", x=(40, 160, 480))
c.save()

c = canvas.Canvas(f"{destino}/pluxee-ficticio.pdf")
y = 800
for t in ["Pluxee", "Refeição", "Saldo disponível", "R$ 890,83", "21 outubro 2026"]:
    c.drawString(40, y, t); y -= 18
c.drawString(40, y, "Mc Donald S"); c.drawString(400, y, "-R$ 42,90"); y -= 18
c.drawString(40, y, "Compra no Refeição • 14:09"); y -= 18
c.drawString(40, y, "Disponibilizacao De Beneficio Online (credito)"); c.drawString(400, y, "+R$ 2.142,05"); y -= 18
c.drawString(40, y, "Refeição • 00:00")
c.save()
