import { describe, expect, it } from 'vitest'
import {
  addDays,
  type ContractFacts,
  contractVariables,
  formatAddress,
  missingForContract,
  moneyInWords,
  salaryCents,
  signingCompany,
  splitAddress,
  validCnpj,
} from './contract.js'

const facts: ContractFacts = {
  personName: 'Marina Oliveira Santos',
  cpf: '529.982.247-25',
  address: 'Rua das Acácias, 120, apto 42, Vila Mariana, São Paulo/SP, CEP 04101-000',
  salaryCents: 850000,
  position: 'Analista de Dados',
  scope: 'Dados',
  startDate: '2027-01-11',
  today: '2027-01-04',
  equipment: 'a definir pelo DP',
  leaderName: 'Marcos Lima',
  company: {
    legalName: 'Marina Santos Consultoria Ltda.',
    cnpj: '11222333000181',
    street: 'Rua das Acácias, 120, sala 3, Vila Mariana',
    zipCode: '04101-000',
    city: 'São Paulo',
    state: 'SP',
  },
  witnesses: [{ name: 'Luana Reis' }, { name: 'Thaliny Costa' }],
}

describe('signingCompany', () => {
  it('has Árvore sign every PJ contract and the company of the person sign the CLT one', () => {
    expect(signingCompany('pj', 'Leitura')).toBe('Leitura')
    expect(signingCompany('pj', 'Escrita')).toBe('Leitura')
    expect(signingCompany('clt', 'Leitura')).toBe('Leitura')
    expect(signingCompany('clt', 'Escrita')).toBe('Escrita')
  })
})

describe('salaryCents', () => {
  it('reads the ways a salary is written in the record', () => {
    expect(salaryCents('R$ 18.000,00')).toBe(1800000)
    expect(salaryCents('7500')).toBe(750000)
    expect(salaryCents('1234.56')).toBe(123456)
    expect(salaryCents('8.500')).toBe(850000)
    expect(salaryCents('R$ 1.234.567,8')).toBe(123456780)
  })

  it('refuses what is not an amount', () => {
    expect(salaryCents('a combinar')).toBeNull()
    expect(salaryCents('0')).toBeNull()
  })
})

describe('moneyInWords', () => {
  it('writes the amount the way a contract does', () => {
    expect(moneyInWords(850000)).toBe('oito mil e quinhentos reais')
    expect(moneyInWords(1255000)).toBe('doze mil quinhentos e cinquenta reais')
    expect(moneyInWords(100)).toBe('um real')
    expect(moneyInWords(10000)).toBe('cem reais')
    expect(moneyInWords(12345)).toBe('cento e vinte e três reais e quarenta e cinco centavos')
    expect(moneyInWords(200000000)).toBe('dois milhões de reais')
    expect(moneyInWords(100030000)).toBe('um milhão e trezentos reais')
    expect(moneyInWords(101)).toBe('um real e um centavo')
  })
})

describe('addresses', () => {
  it('writes the address read from the proof and splits the CEP back out', () => {
    const written = formatAddress({
      street: 'Rua das Acácias, 120, apto 42, Vila Mariana,',
      zipCode: '04101000',
      city: 'São Paulo',
      state: 'sp',
    })
    expect(written).toBe('Rua das Acácias, 120, apto 42, Vila Mariana, São Paulo/SP, CEP 04101-000')
    expect(splitAddress(written as string)).toEqual({
      street: 'Rua das Acácias, 120, apto 42, Vila Mariana, São Paulo/SP',
      zipCode: '04101-000',
    })
    expect(splitAddress('Rua sem CEP, 10')).toBeNull()
  })
})

describe('validCnpj', () => {
  it('checks the digits', () => {
    expect(validCnpj('11.222.333/0001-81')).toBe('11222333000181')
    expect(validCnpj('11.222.333/0001-82')).toBeNull()
    expect(validCnpj('00000000000000')).toBeNull()
  })
})

describe('contractVariables', () => {
  it('fills the CLT template, with the 45-day experience ending on day 44', () => {
    expect(addDays('2027-01-11', 44)).toBe('2027-02-24')
    expect(contractVariables('clt', facts)).toEqual({
      employee_name: 'Marina Oliveira Santos',
      employee_address: 'Rua das Acácias, 120, apto 42, Vila Mariana, São Paulo/SP',
      employee_zip_code: '04101-000',
      employee_cpf: '52998224725',
      position: 'Analista de Dados',
      salary: 850000,
      salary_in_words: 'oito mil e quinhentos reais',
      start_date: '2027-01-11',
      end_date: '2027-02-24',
      equipment: 'a definir pelo DP',
      contract_date: '2027-01-04',
    })
  })

  it('fills the PJ template with the company of the CNPJ card and the two witnesses', () => {
    expect(contractVariables('pj', facts)).toMatchObject({
      contractor_name: 'Marina Santos Consultoria Ltda.',
      contractor_cnpj: '11222333000181',
      contractor_city: 'São Paulo/SP',
      representative_name: 'Marina Oliveira Santos',
      representative_cpf: '52998224725',
      service_scope: 'Dados',
      fee: 850000,
      fee_in_words: 'oito mil e quinhentos reais',
      focal_point: 'Marcos Lima',
      first_witness_name: 'Luana Reis',
      second_witness_name: 'Thaliny Costa',
    })
    expect(Object.keys(contractVariables('pj', facts)).filter((key) => key.endsWith('_cpf'))).toEqual([
      'representative_cpf',
    ])
  })

  it('says what is still missing before the contract can be drafted', () => {
    expect(missingForContract('clt', { ...facts, cpf: undefined, address: 'Rua sem CEP, 10' })).toEqual([
      'o CPF',
      'o endereço com CEP',
    ])
    expect(missingForContract('pj', { ...facts, company: null, witnesses: [] })).toEqual([
      'os dados do Cartão CNPJ',
      'as duas testemunhas',
    ])
    expect(missingForContract('clt', facts)).toEqual([])
  })
})
