import { PICalc } from '../utils/math.ts';

export function calculate(req, res) {
  // HTTP: GET /pi/calculate?decimals=50, MCP: the tool arguments are also available as req.query
  res.json(PICalc(Number(req.query.decimals) || undefined));
}
