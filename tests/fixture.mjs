export function statement() {
  const content =
    'BT /F1 16 Tf 42 700 Td (Example Systems LLC) Tj 0 -25 Td (Data engineering and telemetry processing) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let file = '%PDF-1.4\n';
  let table = 'xref\n0 6\n0000000000 65535 f \n';
  objects.forEach((obj, i) => {
    table += String(file.length).padStart(10, '0') + ' 00000 n \n';
    file += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  return Buffer.from(file + table + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`);
}

export const topic = {
  id: 'one',
  title: 'Telemetry processing',
  agency: 'Example',
  url: 'https://example.org/topic',
  summary: 'Data engineering for telemetry processing.',
};
