import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../lib/prisma';
import { comUsuario } from '../lib/auditoria';
import { traduzirErroBanco } from '../lib/erros-banco';
import { contextoDaRequisicao, exigirLogin, usuarioPode } from '../lib/permissao';
import {
  ErroVeiculo,
  TIPOS_FIPE,
  chassiValido,
  consultarVeiculo,
  decodificarChassi,
  fipe,
  normalizarPlaca,
  placaValida,
  valorFipe,
  type TipoFipe,
} from '../lib/veiculos';
import { integracoesAtivas } from '../lib/integracoes';

/**
 * Cotação de Auto (usuário, 09/11/2026): tabela FIPE, consulta por placa ou
 * chassi e os dados de veículo + perfil da cotação (app.cotacao_auto).
 *
 *   GET /api/veiculos/fipe/marcas?tipo=carros
 *   GET /api/veiculos/fipe/modelos?tipo&marca
 *   GET /api/veiculos/fipe/anos?tipo&marca&modelo
 *   GET /api/veiculos/fipe/valor?tipo&marca&modelo&ano
 *   GET /api/veiculos/consulta?placa=ABC1D23 | ?chassi=...
 *   GET /api/cotacoes/:id/auto      PUT /api/cotacoes/:id/auto
 */

const ABERTAS = ['Em andamento', 'Aguardando retorno'];
const USOS = ['particular', 'aplicativo', 'comercial'];
const SIM_NAO = ['sim', 'nao'];
const GARAGEM_TRABALHO = ['sim', 'nao', 'nao_usa'];

class ErroAuto extends Error {
  constructor(
    mensagem: string,
    public status = 400,
  ) {
    super(mensagem);
  }
}

const idValido = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const tipoFipe = (v: unknown): TipoFipe => (TIPOS_FIPE.includes(v as TipoFipe) ? (v as TipoFipe) : 'carros');
const codigo = (v: unknown) => String(v ?? '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 20);

function responder(reply: FastifyReply, request: FastifyRequest, erro: unknown) {
  if (erro instanceof ErroVeiculo || erro instanceof ErroAuto) return reply.code(erro.status).send({ erro: 'invalido', mensagem: erro.message });
  const t = traduzirErroBanco(erro, 'dados do veículo');
  if (t) return reply.code(t.status).send(t.corpo);
  request.log.error({ err: erro }, 'falha em veículo/cotação auto');
  return reply.code(500).send({ erro: 'interno', mensagem: 'Não foi possível concluir. Tente novamente.' });
}

async function podeVer(request: FastifyRequest, reply: FastifyReply) {
  if (await usuarioPode(request.sessao!.user.id, 'cotacao', 'visualizar')) return true;
  void reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para ver cotações.' });
  return false;
}

type CondutorGravado = { nome: string; cpf: string | null; nascimento: Date | null; sexo: string | null; estado_civil: string | null; relacao: string | null };
const RELACOES = ['filho', 'conjuge', 'pai_mae', 'irmao', 'outro'];
const SEXOS = ['feminino', 'masculino'];
const ESTADOS_CIVIS = ['solteiro', 'casado', 'uniao_estavel', 'divorciado', 'viuvo'];

/** Linha de app.cotacao_auto no formato da tela (com os outros condutores, 24/11/2026). */
function paraTela(a: Awaited<ReturnType<typeof prisma.cotacao_auto.findUnique>>, condutores: CondutorGravado[] = []) {
  if (!a) return null;
  return {
    /** Outros condutores além do principal (usuário, 24/11/2026). */
    condutores: condutores.map((c) => ({
      nome: c.nome,
      cpf: c.cpf ?? '',
      nascimento: c.nascimento ? c.nascimento.toISOString().slice(0, 10) : '',
      sexo: c.sexo ?? '',
      estadoCivil: c.estado_civil ?? '',
      relacao: c.relacao ?? '',
    })),
    placa: a.placa ?? '',
    chassi: a.chassi ?? '',
    renavam: a.renavam ?? '',
    fipeTipo: a.fipe_tipo,
    fipeCodigo: a.fipe_codigo ?? '',
    fipeValor: a.fipe_valor === null ? null : Number(a.fipe_valor),
    fipeReferencia: a.fipe_referencia ?? '',
    marca: a.marca ?? '',
    modelo: a.modelo ?? '',
    anoFabricacao: a.ano_fabricacao ?? null,
    anoModelo: a.ano_modelo ?? null,
    combustivel: a.combustivel ?? '',
    cor: a.cor ?? '',
    zeroKm: a.zero_km,
    blindado: a.blindado,
    kitGas: a.kit_gas,
    cepPernoite: a.cep_pernoite ?? '',
    uso: a.uso,
    condutorESegurado: a.condutor_e_segurado,
    condutorNome: a.condutor_nome ?? '',
    condutorCpf: a.condutor_cpf ?? '',
    condutorNascimento: a.condutor_nascimento ? a.condutor_nascimento.toISOString().slice(0, 10) : '',
    condutorSexo: a.condutor_sexo ?? '',
    condutorEstadoCivil: a.condutor_estado_civil ?? '',
    garagemCasa: a.garagem_casa ?? '',
    garagemTrabalho: a.garagem_trabalho ?? '',
    jovemCondutor: a.jovem_condutor,
    fonte: a.fonte,
    consultadoEm: a.consultado_em,
    atualizadoEm: a.atualizado_em,
  };
}

export async function rotasVeiculos(app: FastifyInstance) {
  // ─────────── FIPE ───────────
  app.get('/api/veiculos/fipe/marcas', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await podeVer(request, reply))) return;
    const q = request.query as { tipo?: string };
    try {
      const l = await fipe<{ codigo: string; nome: string }[]>(`/${tipoFipe(q.tipo)}/marcas`, request.sessao!.user.id);
      return l.map((m) => ({ codigo: String(m.codigo), nome: m.nome }));
    } catch (e) {
      return responder(reply, request, e);
    }
  });

  app.get('/api/veiculos/fipe/modelos', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await podeVer(request, reply))) return;
    const q = request.query as { tipo?: string; marca?: string };
    try {
      const r = await fipe<{ modelos: { codigo: number | string; nome: string }[] }>(`/${tipoFipe(q.tipo)}/marcas/${codigo(q.marca)}/modelos`, request.sessao!.user.id);
      return r.modelos.map((m) => ({ codigo: String(m.codigo), nome: m.nome }));
    } catch (e) {
      return responder(reply, request, e);
    }
  });

  app.get('/api/veiculos/fipe/anos', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await podeVer(request, reply))) return;
    const q = request.query as { tipo?: string; marca?: string; modelo?: string };
    try {
      const l = await fipe<{ codigo: string; nome: string }[]>(`/${tipoFipe(q.tipo)}/marcas/${codigo(q.marca)}/modelos/${codigo(q.modelo)}/anos`, request.sessao!.user.id);
      // 32000 = "Zero KM" na FIPE
      return l.map((a) => ({ codigo: a.codigo, nome: a.nome.replace(/^32000/, 'Zero KM') }));
    } catch (e) {
      return responder(reply, request, e);
    }
  });

  app.get('/api/veiculos/fipe/valor', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await podeVer(request, reply))) return;
    const q = request.query as { tipo?: string; marca?: string; modelo?: string; ano?: string };
    try {
      const v = await fipe<{ Valor: string; Marca: string; Modelo: string; AnoModelo: number; Combustivel: string; CodigoFipe: string; MesReferencia: string }>(
        `/${tipoFipe(q.tipo)}/marcas/${codigo(q.marca)}/modelos/${codigo(q.modelo)}/anos/${codigo(q.ano)}`,
        request.sessao!.user.id,
      );
      return {
        valor: valorFipe(v.Valor),
        marca: v.Marca,
        modelo: v.Modelo,
        anoModelo: v.AnoModelo === 32000 ? null : v.AnoModelo,
        zeroKm: v.AnoModelo === 32000,
        combustivel: v.Combustivel,
        codigoFipe: v.CodigoFipe,
        referencia: v.MesReferencia,
      };
    } catch (e) {
      return responder(reply, request, e);
    }
  });

  // ─────────── Placa / chassi ───────────
  /**
   * Consulta o veículo. Sem provedor configurado devolve disponivel=false (a
   * tela orienta preencher pela FIPE); com chassi, sempre devolve o que dá
   * para ler do próprio chassi (fabricante e ano do modelo).
   */
  app.get('/api/veiculos/consulta', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await podeVer(request, reply))) return;
    const q = request.query as { placa?: string; chassi?: string };
    try {
      let tipo: 'placa' | 'chassi';
      let valor: string;
      if (q.chassi) {
        valor = String(q.chassi).toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!chassiValido(valor)) throw new ErroAuto('Chassi inválido: são 17 letras/números, sem I, O e Q.');
        tipo = 'chassi';
      } else {
        valor = normalizarPlaca(String(q.placa ?? ''));
        if (!placaValida(valor)) throw new ErroAuto('Placa inválida. Use ABC1234 ou ABC1D23 (Mercosul).');
        tipo = 'placa';
      }
      const decodificado = tipo === 'chassi' ? decodificarChassi(valor) : null;
      const provedor = (await integracoesAtivas('VEICULO')).length > 0;
      const r = await consultarVeiculo(tipo, valor, request.sessao!.user.id);
      if (!r) {
        return {
          disponivel: false,
          mensagem: provedor
            ? 'A consulta não trouxe dados.'
            : 'Consulta por placa/chassi ainda não contratada (Configurações › Integrações › veiculo_placa). Escolha o veículo na tabela FIPE.',
          decodificado,
        };
      }
      return { disponivel: true, doCache: r.doCache, fonte: r.integracao, dados: r.dados, decodificado };
    } catch (e) {
      return responder(reply, request, e);
    }
  });

  // ─────────── Dados de Auto da cotação ───────────
  app.get('/api/cotacoes/:id/auto', { preHandler: exigirLogin }, async (request, reply) => {
    if (!(await podeVer(request, reply))) return;
    const id = idValido((request.params as { id: string }).id);
    const c = id
      ? await prisma.cotacao.findUnique({
          where: { id },
          select: {
            id: true,
            status: true,
            ramo: { select: { nome: true, dados_veiculo: true } },
            auto: { include: { condutores: { orderBy: { ordem: 'asc' } } } },
            pessoa: { select: { pessoa_endereco: { where: { principal: true }, select: { cep: true, logradouro: { select: { cep: true } } } } } },
          },
        })
      : null;
    if (!c) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: 'Cotação não encontrada.' });
    const en = c.pessoa.pessoa_endereco[0];
    return {
      cotacaoId: c.id,
      status: c.status,
      ramo: c.ramo.nome,
      pedeVeiculo: c.ramo.dados_veiculo,
      editavel: ABERTAS.includes(c.status),
      /** CEP do cadastro do cliente: sugestão para o CEP de pernoite. */
      cepCliente: en?.cep ?? en?.logradouro.cep ?? null,
      dados: paraTela(c.auto, c.auto?.condutores ?? []),
    };
  });

  app.put('/api/cotacoes/:id/auto', { preHandler: exigirLogin }, async (request, reply) => {
    const usuario = request.sessao!.user.id;
    const [incluir, editar] = await Promise.all([usuarioPode(usuario, 'cotacao', 'incluir'), usuarioPode(usuario, 'cotacao', 'editar')]);
    if (!incluir && !editar) return reply.code(403).send({ erro: 'acesso_negado', mensagem: 'Seu perfil não tem permissão para editar cotações.' });
    const id = idValido((request.params as { id: string }).id);
    const e = (request.body ?? {}) as Record<string, unknown>;
    try {
      const c = id ? await prisma.cotacao.findUnique({ where: { id }, select: { status: true } }) : null;
      if (!c) throw new ErroAuto('Cotação não encontrada.', 404);
      if (!ABERTAS.includes(c.status)) throw new ErroAuto(`Esta cotação está "${c.status}": os dados não podem mais mudar.`, 409);

      const t = (v: unknown, max = 120) => {
        const s = String(v ?? '').trim();
        return s ? s.slice(0, max) : null;
      };
      const dig = (v: unknown) => String(v ?? '').replace(/\D/g, '');
      const anoOuNulo = (v: unknown, nome: string) => {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1900 || n > new Date().getFullYear() + 1) throw new ErroAuto(`${nome} inválido.`);
        return n;
      };
      const opcao = (v: unknown, validas: string[], nome: string) => {
        const s = String(v ?? '');
        if (!s) return null;
        if (!validas.includes(s)) throw new ErroAuto(`${nome} inválido.`);
        return s;
      };

      const placa = e.placa ? normalizarPlaca(String(e.placa)) : null;
      if (placa && !placaValida(placa)) throw new ErroAuto('Placa inválida. Use ABC1234 ou ABC1D23 (Mercosul).');
      const chassi = e.chassi ? String(e.chassi).toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
      if (chassi && !chassiValido(chassi)) throw new ErroAuto('Chassi inválido: são 17 letras/números, sem I, O e Q.');
      const cep = dig(e.cepPernoite) || null;
      if (cep && cep.length !== 8) throw new ErroAuto('CEP de pernoite incompleto.');
      const condutorESegurado = e.condutorESegurado !== false;
      const cpf = condutorESegurado ? null : dig(e.condutorCpf) || null;
      if (cpf && cpf.length !== 11) throw new ErroAuto('CPF do condutor incompleto.');
      let fipeValor: number | null = null;
      if (e.fipeValor !== null && e.fipeValor !== undefined && e.fipeValor !== '') {
        fipeValor = Math.round(Number(e.fipeValor) * 100) / 100;
        if (!Number.isFinite(fipeValor) || fipeValor < 0) throw new ErroAuto('Valor FIPE inválido.');
      }
      const nascimento = !condutorESegurado && e.condutorNascimento ? new Date(`${String(e.condutorNascimento).slice(0, 10)}T00:00:00Z`) : null;
      if (nascimento && Number.isNaN(nascimento.getTime())) throw new ErroAuto('Nascimento do condutor inválido.');
      const fonte = ['manual', 'fipe', 'consulta'].includes(String(e.fonte)) ? String(e.fonte) : 'manual';

      const dados = {
        placa,
        chassi,
        renavam: t(dig(e.renavam), 11),
        fipe_tipo: tipoFipe(e.fipeTipo),
        fipe_codigo: t(e.fipeCodigo, 20),
        fipe_valor: fipeValor,
        fipe_referencia: t(e.fipeReferencia, 40),
        marca: t(e.marca, 80),
        modelo: t(e.modelo, 150),
        ano_fabricacao: anoOuNulo(e.anoFabricacao, 'Ano de fabricação'),
        ano_modelo: anoOuNulo(e.anoModelo, 'Ano do modelo'),
        combustivel: t(e.combustivel, 40),
        cor: t(e.cor, 40),
        zero_km: e.zeroKm === true,
        blindado: e.blindado === true,
        kit_gas: e.kitGas === true,
        cep_pernoite: cep,
        uso: opcao(e.uso, USOS, 'Uso do veículo') ?? 'particular',
        condutor_e_segurado: condutorESegurado,
        condutor_nome: condutorESegurado ? null : t(e.condutorNome, 150),
        condutor_cpf: cpf,
        condutor_nascimento: nascimento,
        condutor_sexo: condutorESegurado ? null : t(e.condutorSexo, 20),
        condutor_estado_civil: condutorESegurado ? null : t(e.condutorEstadoCivil, 30),
        garagem_casa: opcao(e.garagemCasa, SIM_NAO, 'Garagem em casa'),
        garagem_trabalho: opcao(e.garagemTrabalho, GARAGEM_TRABALHO, 'Garagem no trabalho'),
        jovem_condutor: e.jovemCondutor === true ? true : e.jovemCondutor === false ? false : null,
        fonte,
        consultado_em: fonte === 'consulta' ? new Date() : undefined,
      };
      if (dados.ano_fabricacao && dados.ano_modelo && dados.ano_modelo < dados.ano_fabricacao) throw new ErroAuto('O ano do modelo não pode ser menor que o de fabricação.');

      // Outros condutores (usuário, 24/11/2026): linha sem nome é ignorada (a tela abre uma em branco).
      const brutos = Array.isArray(e.condutores) ? (e.condutores as Record<string, unknown>[]) : [];
      const condutores: CondutorGravado[] = [];
      for (const [i, c] of brutos.entries()) {
        const nome = t(c?.nome, 150);
        if (!nome) {
          if (dig(c?.cpf) || c?.nascimento) throw new ErroAuto(`Informe o nome do ${i + 1}º condutor adicional.`);
          continue;
        }
        const cpfC = dig(c.cpf) || null;
        if (cpfC && cpfC.length !== 11) throw new ErroAuto(`CPF de ${nome} incompleto.`);
        const nasc = c.nascimento ? new Date(`${String(c.nascimento).slice(0, 10)}T00:00:00Z`) : null;
        if (nasc && (Number.isNaN(nasc.getTime()) || nasc > new Date())) throw new ErroAuto(`Nascimento de ${nome} inválido.`);
        condutores.push({
          nome,
          cpf: cpfC,
          nascimento: nasc,
          sexo: opcao(c.sexo, SEXOS, `Sexo de ${nome}`),
          estado_civil: opcao(c.estadoCivil, ESTADOS_CIVIS, `Estado civil de ${nome}`),
          relacao: opcao(c.relacao, RELACOES, `Relação de ${nome} com o segurado`),
        });
      }
      if (condutores.length > 10) throw new ErroAuto('No máximo 10 condutores adicionais.');

      const salvo = await comUsuario(contextoDaRequisicao(request), async (tx) => {
        const a = await tx.cotacao_auto.upsert({ where: { cotacao_id: id! }, create: { cotacao_id: id!, ...dados }, update: dados });
        await tx.cotacao_auto_condutor.deleteMany({ where: { cotacao_id: id! } });
        if (condutores.length) await tx.cotacao_auto_condutor.createMany({ data: condutores.map((c, i) => ({ ...c, cotacao_id: id!, ordem: i + 1 })) });
        return a;
      });
      return { dados: paraTela(salvo, condutores) };
    } catch (erro) {
      return responder(reply, request, erro);
    }
  });
}
