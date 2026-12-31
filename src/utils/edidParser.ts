/*!
 * Copyright (C) 2023 Lju
 *
 * (Based on original work from https://raw.githubusercontent.com/dgallegos/edidreader/27956d35ada72da3713d5f2c92145964016abc2d/app/js/edid.js)
 *
 * This file is part of Astra Monitor extension for GNOME Shell.
 * [https://github.com/AstraExt/astra-monitor]
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 *
 * Parser of the EDID (Extended Display Identification Data) of a display: name,
 * manufacturer, serial number, size, capabilities and timings.
 */

// Names of the display manufacturers by PNP ID
const manufacturers: Record<string, string> = {
    ACI: 'Asus',
    ACR: 'Acer',
    ACT: 'Targa',
    ADI: 'ADI Corporation',
    AMW: 'AMW',
    AOC: 'AOC',
    API: 'Acer',
    APP: 'Apple',
    ART: 'ArtMedia',
    AST: 'AST Research',
    AUO: 'AU Optronics',
    BMM: 'BMM',
    BNQ: 'BenQ',
    BOE: 'BOE Display Technology',
    CPL: 'Compal Electronics',
    CPQ: 'COMPAQ',
    CTX: 'CTX',
    DEC: 'Digital Equipment Corporation',
    DEL: 'Dell',
    DPC: 'Delta Electronics',
    DWE: 'Daewoo Telecom',
    ECS: 'ELITEGROUP Computer Systems',
    EIZ: 'EIZO',
    EPI: 'Envision Peripherals',
    FCM: 'Funai Electric Company',
    FUS: 'Fujitsu Siemens',
    GSM: 'LG',
    GWY: 'Gateway 2000',
    HEI: 'Hyundai',
    HIQ: 'Hyundai',
    HIT: 'Hitachi',
    HSD: 'Hannspree',
    HSL: 'Hansol',
    HTC: 'Hitachi',
    HWP: 'HP',
    IBM: 'IBM',
    ICL: 'Fujitsu',
    IFS: 'InFocus',
    IQT: 'Hyundai',
    IVM: 'Iiyama',
    KDS: 'KDS',
    KFC: 'KFC Computek',
    LEN: 'Lenovo',
    LGD: 'LG',
    LKM: 'ADLAS / AZALEA',
    LNK: 'LINK Technologies',
    LPL: 'LG Philips',
    LTN: 'Lite-On',
    MAG: 'MAG InnoVision',
    MAX: 'Maxdata',
    MEI: 'Panasonic',
    MEL: 'Mitsubishi',
    MIR: 'miro Computer Products',
    MTC: 'MITAC',
    NAN: 'NANAO',
    NEC: 'NEC',
    NOK: 'Nokia',
    NOV: 'Novastar',
    NVD: 'Nvidia',
    OQI: 'OPTIQUEST',
    PBN: 'Packard Bell',
    PCK: 'Daewoo',
    PDC: 'Polaroid',
    PGS: 'Princeton Graphic Systems',
    PHL: 'Philips',
    PRT: 'Princeton',
    REL: 'Relisys',
    SAM: 'Samsung',
    SEC: 'Seiko Epson',
    SMI: 'Smile',
    SMC: 'Samtron',
    SNI: 'Siemens',
    SNY: 'Sony',
    SPT: 'Sceptre',
    SRC: 'Shamrock Technology',
    STN: 'Samtron',
    STP: 'Sceptre',
    TAT: 'Tatung',
    TRL: 'Royal Information Company',
    TSB: 'Toshiba',
    UNM: 'Unisys Corporation',
    VSC: 'ViewSonic',
    WTC: 'Wen Technology',
    ZCM: 'Zenith Data System',
    HPA: 'ZYTOR COMMUNICATIONS',
    ZTC: 'ZYDAS TECHNOLOGY CORPORATION',
    ZYP: 'ZYPCOM INC',
    ZYT: 'ZYTEX COMPUTERS',
    ZYX: 'ZYXEL',
    TTL: '2-TEL B.V',
    BUT: '21ST CENTURY ENTERTAINMENT',
    TCM: '3COM CORPORATION',
    TDP: '3D PERCEPTION',
    VSD: '3M',
    SIX: 'ZUNIQ DATA CORPORATION',
    ZYD: 'ZYDACRON INC',
    NOD: '3NOD DIGITAL TECHNOLOGY CO. LTD.',
    NGS: 'A D S EXPORTS',
    ACG: 'A&R CAMBRIDGE LTD.',
    APV: 'A+V LINK',
    AVX: 'A/VAUX ELECTRONICS',
    AAN: 'AAEON TECHNOLOGY INC.',
    TRU: 'AASHIMA TECHNOLOGY B.V.',
    AAM: 'AAVA MOBILE OY',
    GEH: 'ABACO SYSTEMS, INC.',
    ABS: 'ABACO SYSTEMS, INC.',
    ABA: 'ABBAHOME INC.',
    MEG: 'ABEAM TECH LTD.',
    ATC: 'ABLY-TECH CORPORATION',
    ABC: 'ABOCOM SYSTEM INC.',
    AWC: 'ACCESS WORKS COMM INC',
    PKA: 'ACCO UK LTD.',
    ACC: 'ACCTON TECHNOLOGY CORPORATION',
    ACU: 'ACCULOGIC',
    ASL: 'ACCUSCENE CORPORATION LTD',
    ANT: 'ACE CAD ENTERPRISE COMPANY LTD',
    CHE: 'ACER INC',
    ALI: 'ACER LABS',
    ANX: 'ACER NETXUS INC',
    ACK: 'ACKSYS',
    ADC: 'ACNHOR DATACOMM',
    CAL: 'ACON',
    ALK: 'ACROLINK INC',
    ACM: 'ACROLOOP MOTION CONTROL SYSTEMS INC',
    LAB: 'ACT LABS LTD',
    ACE: 'ACTEK ENGINEERING PTY LTD',
    AEI: 'ACTIONTEC ELECTRIC INC',
    ACV: 'ACTIVCARD S.A',
    ACB: 'ACULAB LTD',
    ALM: 'ACUTEC LTD.',
    GLE: 'AD ELECTRONICS',
    ADM: 'AD LIB MULTIMEDIA INC',
    ADP: 'ADAPTEC INC',
    ADX: 'ADAX INC',
    RSH: 'ADC-CENTRE',
    AVE: 'ADD VALUE ENTERPISES (ASIA) PTE LTD',
    ADZ: 'ADDER TECHNOLOGY LTD',
    ADA: 'ADDI-DATA GMBH',
    DPM: 'ADPM SYNTHESIS SAS',
    AXB: 'ADRIENNE ELECTRONICS CORPORATION',
    ADT: 'ADTEK',
    ADK: 'ADTEK SYSTEM SCIENCE COMPANY LTD',
    FLE: 'ADTI MEDIA, INC',
    AND: 'ADTRAN INC',
    AGM: "ADVAN INT'L CORPORATION",
    AVN: 'ADVANCE COMPUTER CORPORATION',
    MSM: 'ADVANCED DIGITAL SYSTEMS',
    AED: 'ADVANCED ELECTRONIC DESIGNS, INC.',
    RJS: 'ADVANCED ENGINEERING',
    GRV: 'ADVANCED GRAVIS',
    AIR: 'ADVANCED INTEG. RESEARCH INC',
    ALR: 'ADVANCED LOGIC',
    ADV: 'ADVANCED MICRO DEVICES INC',
    EVE: 'ADVANCED MICRO PERIPHERALS LTD',
    AOE: 'ADVANCED OPTICS ELECTRONICS, INC.',
    ADD: 'ADVANCED PERIPHERAL DEVICES INC',
    ABV: 'ADVANCED RESEARCH TECHNOLOGY',
    PSA: 'ADVANCED SIGNAL PROCESSING TECHNOLOGIES',
    AHC: 'ADVANTECH CO., LTD.',
    ADH: 'AERODATA HOLDINGS LTD',
    AEP: 'AETAS PERIPHERAL INTERNATIONAL',
    AET: 'AETHRA TELECOMUNICAZIONI S.R.L.',
    CHS: 'AGENTUR CHAIROS',
    AGT: 'AGILENT TECHNOLOGIES',
    ASI: 'AHEAD SYSTEMS',
    AIM: 'AIMS LAB INC',
    AYR: 'AIRLIB, INC',
    AWL: 'AIRONET WIRELESS COMMUNICATIONS, INC',
    AIW: 'AIWA COMPANY LTD',
    AJA: 'AJA VIDEO SYSTEMS, INC.',
    AKE: 'AKAMI ELECTRIC CO.,LTD',
    AKB: 'AKEBIA LTD',
    AKI: 'AKIA CORPORATION',
    ALH: 'AL SYSTEMS',
    ALA: 'ALACRON INC',
    ALN: 'ALANA TECHNOLOGIES',
    AOT: 'ALCATEL',
    ABE: 'ALCATEL BELL',
    ADB: 'ALDEBBARON',
    ALE: 'ALENCO BV',
    ALX: 'ALEXON CO.,LTD.',
    AFA: 'ALFA INC',
    ALO: 'ALGOLITH INC.',
    AGO: 'ALGOLTEK, INC.',
    AIS: 'ALIEN INTERNET SERVICES',
    ABD: 'ALLEN BRADLEY COMPANY',
    ALL: 'ALLIANCE SEMICONDUCTOR CORPORATION',
    ATI: 'ALLIED TELESIS KK',
    ATK: "ALLIED TELESYN INT'L",
    ATA: 'ALLIED TELESYN INTERNATIONAL (ASIA) PTE LTD',
    ACO: 'ALLION COMPUTER INC.',
    XAD: 'ALPHA DATA',
    AEJ: 'ALPHA ELECTRONICS COMPANY',
    ATD: 'ALPHA TELECOM INC',
    ATP: 'ALPHA-TOP CORPORATION',
    ALV: 'ALPHAVIEW LCD',
    APE: 'ALPINE ELECTRONICS, INC.',
    ALP: 'ALPS ELECTRIC COMPANY LTD',
    AUI: 'ALPS ELECTRIC INC',
    ARC: 'ALTA RESEARCH CORPORATION',
    ALC: 'ALTEC CORPORATION',
    ALJ: 'ALTEC LANSING',
    AIX: 'ALTINEX, INC.',
    AIE: 'ALTMANN INDUSTRIEELEKTRONIK',
    ACS: 'ALTOS COMPUTER SYSTEMS',
    AIL: 'ALTOS INDIA LTD',
    ALT: 'ALTRA',
    CNC: 'ALVEDON COMPUTERS LTD',
    AMB: 'AMBIENT TECHNOLOGIES, INC.',
    AMD: 'AMDEK CORPORATION',
    AOL: 'AMERICA ONLINE',
    YOW: 'AMERICAN BIOMETRIC COMPANY',
    AXP: 'AMERICAN EXPRESS',
    AXI: 'AMERICAN MAGNETICS',
    AMI: 'AMERICAN MEGATRENDS INC',
    MCA: 'AMERICAN NUCLEAR SYSTEMS INC',
    CNB: 'AMERICAN POWER CONVERSION',
    APC: 'AMERICAN POWER CONVERSION',
    AMN: 'AMIMON LTD.',
    AMO: 'AMINO TECHNOLOGIES PLC AND AMINO COMMUNICATIONS LIMITED',
    AKL: 'AMIT LTD',
    AMP: 'AMP INC',
    AII: 'AMPTRON INTERNATIONAL INC.',
    AMT: 'AMT INTERNATIONAL INDUSTRY',
    AMR: 'AMTRAN TECHNOLOGY CO., LTD.',
    AMX: 'AMX LLC',
    BBB: 'AN-NAJAH UNIVERSITY',
    ANA: 'ANAKRON',
    ADN: 'ANALOG & DIGITAL DEVICES TEL. INC',
    ADS: 'ANALOG DEVICES INC',
    ANW: 'ANALOG WAY SAS',
    ANL: 'ANALOGIX SEMICONDUCTOR, INC',
    AAE: 'ANATEK ELECTRONICS INC.',
    ABT: 'ANCHOR BAY TECHNOLOGIES, INC.',
    ANC: 'ANCOT',
    AML: 'ANDERSON MULTIMEDIA COMMUNICATIONS (HK) LIMITED',
    ANP: 'ANDREW NETWORK PRODUCTION',
    ANI: 'ANIGMA INC',
    ANK: 'ANKO ELECTRONIC COMPANY LTD',
    AAT: 'ANN ARBOR TECHNOLOGIES',
    ANO: 'ANORAD CORPORATION',
    ANR: 'ANR LTD',
    ANS: 'ANSEL COMMUNICATION COMPANY',
    AEC: 'ANTEX ELECTRONICS CORPORATION',
    AOA: 'AOPEN INC.',
    APX: 'AP DESIGNS LTD',
    DNG: 'APACHE MICRO PERIPHERALS INC',
    APL: 'APLICOM OY',
    APN: 'APPIAN TECH INC',
    APD: 'APPLIADATA',
    APM: 'APPLIED MEMORY TECH',
    ACL: 'APRICOT COMPUTERS',
    APR: 'APRILIA S.P.A.',
    ATJ: 'ARCHITEK CORPORATION',
    ACH: 'ARCHTEK TELECOM CORPORATION',
    ATL: 'ARCUS TECHNOLOGY LTD',
    ARD: 'AREC INC.',
    ARS: 'ARESCOM INC',
    AGL: 'ARGOLIS',
    ARI: 'ARGOSY RESEARCH INC',
    ARG: 'ARGUS ELECTRONICS CO., LTD',
    ACA: 'ARIEL CORPORATION',
    ARM: 'ARIMA',
    ADE: 'ARITHMOS, INC.',
    ARK: 'ARK LOGIC INC',
    ARL: 'ARLOTTO COMNET INC',
    AMS: 'ARMSTEL, INC.',
    AIC: 'ARNOS INSTURMENTS & COMPUTER SYSTEMS',
    ARR: 'ARRIS GROUP, INC.',
    IMB: 'ART S.R.L.',
    AGI: 'ARTISH GRAPHICS INC',
    NPA: 'ARVANICS',
    AKM: 'ASAHI KASEI MICROSYSTEMS COMPANY LTD',
    ASN: 'ASANTE TECH INC',
    HER: 'ASCOM BUSINESS SYSTEMS',
    ASC: 'ASCOM STRATEGIC TECHNOLOGY UNIT',
    ASM: 'ASEM S.P.A.',
    AEM: 'ASEM S.P.A.',
    ASE: 'ASEV DISPLAY LABS',
    ASH: 'ASHTON BENTLEY CONCEPTS',
    AMA: 'ASIA MICROELECTRONIC DEVELOPMENT INC',
    ASK: 'ASK A/S',
    DYN: 'ASKEY COMPUTER CORPORATION',
    AKY: 'ASKEY COMPUTER CORPORATION',
    ASP: 'ASP MICROELECTRONICS LTD',
    ACP: 'ASPEN TECH INC',
    JAC: 'ASTEC INC',
    ADL: 'ASTRA SECURITY PRODUCTS LTD',
    ATO: 'ASTRO DESIGN, INC.',
    AHQ: 'ASTRO HQ LLC',
    ASU: 'ASUSCOM NETWORK INC',
    AUS: 'ASUSTEK COMPUTER INC',
    ATT: 'AT&T',
    GIS: 'AT&T GLOBAL INFO SOLUTIONS',
    HSM: 'AT&T MICROELECTRONICS',
    TME: 'AT&T MICROELECTRONICS',
    PDN: 'AT&T PARADYNE',
    AVJ: 'ATELIER VISION CORPORATION',
    ATH: 'ATHENA INFORMATICA S.R.L.',
    ATN: 'ATHENA SMARTCARD SOLUTIONS LTD.',
    ATX: 'ATHENIX CORPORATION',
    BUJ: 'ATI TECH INC',
    CFG: 'ATLANTIS',
    ATM: 'ATM LTD',
    AKP: 'ATOM KOMPLEX PRYLAD',
    AMC: 'ATTACHMATE CORPORATION',
    FWA: 'ATTERO TECH, LLC',
    APT: 'AUDIO PROCESSING TECHNOLOGY LTD',
    ASX: 'AUDIOSCIENCE',
    AUG: 'AUGUST HOME, INC.',
    AVC: 'AURAVISION CORPORATION',
    AUR: 'AUREAL SEMICONDUCTOR',
    APS: 'AUTOLOGIC INC',
    CLT: 'AUTOMATED COMPUTER CONTROL SYSTEMS',
    AUT: 'AUTOTIME CORPORATION',
    AUV: 'AUVIDEA GMBH',
    AVL: 'AVALUE TECHNOLOGY INC.',
    ALS: 'AVANCE LOGIC INC',
    AVS: 'AVATRON SOFTWARE INC.',
    AVA: 'AVAYA COMMUNICATION',
    AVG: 'AVEGANT CORPORATION',
    AEN: 'AVENCALL',
    AVR: 'AVER INFORMATION INC.',
    AVD: 'AVID ELECTRONICS CORPORATION',
    AVM: 'AVM GMBH',
    AVO: 'AVOCENT CORPORATION',
    AAA: 'AVOLITES LTD',
    AVT: 'AVTEK (ELECTRONICS) PTY LTD',
    ACD: 'AWETA BV',
    AXL: 'AXEL',
    AXE: 'AXELL CORPORATION',
    AXC: 'AXIOMTEK CO., LTD.',
    AXO: 'AXONIC LABS LLC',
    AXT: 'AXTEND TECHNOLOGIES INC',
    AXX: 'AXXON COMPUTER CORPORATION',
    AXY: 'AXYZ AUTOMATION SERVICES, INC',
    AYD: 'AYDIN DISPLAYS',
    AZM: 'AZ MIDDELHEIM - RADIOTHERAPY',
    AZT: 'AZTECH SYSTEMS LTD',
    BBH: 'B&BH',
    SMR: 'B.& V. S.R.L.',
    BFE: 'B.F. ENGINEERING CORPORATION',
    BUG: 'B.U.G., INC.',
    BNO: 'BANG & OLUFSEN',
    BNK: 'BANKSIA TECH PTY LTD',
    BAN: 'BANYAN',
    BRC: 'BARC',
    BDS: 'BARCO DISPLAY SYSTEMS',
    BCD: 'BARCO GMBH',
    BGB: 'BARCO GRAPHICS N.V',
    BPS: 'BARCO, N.V.',
    DDS: 'BARCO, N.V.',
    BEO: 'BAUG & OLUFSEN',
    BCC: 'BEAVER COMPUTER CORPORATON',
    BEC: 'BECKHOFF AUTOMATION',
    BEI: 'BECKWORTH ENTERPRISES INC',
    LHC: 'BEIHAI CENTURY JOINT INNOVATION TECHNOLOGY CO.,LTD',
};

const BLOCK_LENGTH = 128;
const HEADER = [0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00];

const DESCRIPTORS = [54, 72, 90, 108];
const DESCRIPTOR_LENGTH = 18;
const DESCRIPTOR_SERIAL = 0xff;
const DESCRIPTOR_NAME = 0xfc;

const WHITE_SYNC_LEVELS = ['+0.7/−0.3 V', '+0.714/−0.286 V', '+1.0/−0.4 V', '+0.7/0 V'];

export interface BasicDisplayParams {
    digitalInput: boolean;
    // When digitalInput is true:
    vesaDfpCompatible?: boolean;
    // When analog:
    whiteSyncLevels?: string;
    blankToBlack?: boolean;
    separateSyncSupported?: boolean;
    compositeSyncSupported?: boolean;
    syncOnGreen?: boolean;
    vsyncSerrated?: boolean;
    /** Centimeters, 0 when unknown */
    maxHorImgSize: number;
    maxVertImgSize: number;
    displayGamma?: number;
    dpmsStandby: boolean;
    dpmsSuspend: boolean;
    dpmsActiveOff: boolean;
    /** Index of the color encodings (digital) or of the color type (analog) */
    displayType: number;
    standardSRgb: boolean;
    preferredTiming: boolean;
    gtfSupported: boolean;
}

export interface DisplayTiming {
    width: number;
    height: number;
    /** Hz */
    refreshRate: number;
}

export interface EDID {
    /** Name of the manufacturer, its PNP ID when unknown */
    manufacturer: string;
    modelName: string;
    productCode: number;
    /** Text of the serial number descriptor or the numeric serial number */
    serialNumber: string | number;
    /** "week/year" or "year" */
    manufactureDate: string;
    /** For example "1.4" */
    edidVersion: string;
    bdp: BasicDisplayParams;
    /** Detailed timings, the preferred one is the first */
    timings: DisplayTiming[];
    /** Refresh rates in Hz of the standard timings */
    standardRefreshRates: number[];
}

export class EdidParser {
    /**
     * Parses the base block of an EDID.
     * @returns null when it is missing or not valid, as for a disconnected display
     */
    public static parseEdid(hexEdid: string): EDID | null {
        const bytes: number[] = [];
        for(let i = 0; i + 1 < hexEdid.length && bytes.length < BLOCK_LENGTH; i += 2)
            bytes.push(parseInt(hexEdid.substring(i, i + 2), 16));

        if(bytes.length < BLOCK_LENGTH) return null;
        if(HEADER.some((value, index) => bytes[index] !== value)) return null;

        const pnpId = EdidParser.getPnpId(bytes);
        const edid: EDID = {
            manufacturer: manufacturers[pnpId] ?? pnpId,
            modelName: '',
            productCode: bytes[10] | (bytes[11] << 8),
            // Unsigned: the highest byte would make it negative
            serialNumber:
                (bytes[12] | (bytes[13] << 8) | (bytes[14] << 16) | (bytes[15] << 24)) >>> 0,
            manufactureDate: EdidParser.getManufactureDate(bytes),
            edidVersion: `${bytes[18]}.${bytes[19]}`,
            bdp: EdidParser.getBasicDisplayParams(bytes),
            timings: [],
            standardRefreshRates: EdidParser.getStandardRefreshRates(bytes),
        };

        for(const start of DESCRIPTORS) {
            const descriptor = bytes.slice(start, start + DESCRIPTOR_LENGTH);
            if(descriptor[0] !== 0 || descriptor[1] !== 0) {
                const timing = EdidParser.getTiming(descriptor);
                if(timing) edid.timings.push(timing);
            } else if(descriptor[3] === DESCRIPTOR_NAME) {
                edid.modelName = EdidParser.getDescriptorText(descriptor);
            } else if(descriptor[3] === DESCRIPTOR_SERIAL) {
                edid.serialNumber =
                    EdidParser.getDescriptorText(descriptor) || edid.serialNumber;
            }
        }
        return edid;
    }

    /** Three letters of 5 bits each, 1 is A */
    private static getPnpId(bytes: number[]): string {
        const id = (bytes[8] << 8) | bytes[9];
        return [id >> 10, id >> 5, id]
            .map(letter => String.fromCharCode(64 + (letter & 0x1f)))
            .join('');
    }

    private static getManufactureDate(bytes: number[]): string {
        const week = bytes[16];
        const year = bytes[17] + 1990;
        // 0: not specified, 255: the year is the one of the model
        return week === 0 || week === 0xff ? `${year}` : `${week}/${year}`;
    }

    private static getBasicDisplayParams(bytes: number[]): BasicDisplayParams {
        const input = bytes[20];
        const features = bytes[24];
        const digitalInput = !!(input & 0x80);
        // EDID 1.4 gave another meaning to some of the bits
        const isBefore14 = bytes[18] === 1 && bytes[19] < 4;

        const params: BasicDisplayParams = {
            digitalInput,
            maxHorImgSize: bytes[21],
            maxVertImgSize: bytes[22],
            displayGamma: bytes[23] === 0xff ? undefined : (bytes[23] + 100) / 100,
            dpmsStandby: !!(features & 0x80),
            dpmsSuspend: !!(features & 0x40),
            dpmsActiveOff: !!(features & 0x20),
            displayType: (features >> 3) & 0x03,
            standardSRgb: !!(features & 0x04),
            preferredTiming: !!(features & 0x02),
            gtfSupported: isBefore14 && !!(features & 0x01),
        };

        if(digitalInput) {
            params.vesaDfpCompatible = isBefore14 && !!(input & 0x01);
        } else {
            params.whiteSyncLevels = WHITE_SYNC_LEVELS[(input >> 5) & 0x03];
            params.blankToBlack = !!(input & 0x10);
            params.separateSyncSupported = !!(input & 0x08);
            params.compositeSyncSupported = !!(input & 0x04);
            params.syncOnGreen = !!(input & 0x02);
            params.vsyncSerrated = !!(input & 0x01);
        }
        return params;
    }

    private static getStandardRefreshRates(bytes: number[]): number[] {
        const rates: number[] = [];
        for(let i = 38; i < 54; i += 2) {
            // Unused slots are filled with 0x0101
            if(bytes[i] === 0 || (bytes[i] === 0x01 && bytes[i + 1] === 0x01)) continue;
            rates.push((bytes[i + 1] & 0x3f) + 60);
        }
        return rates;
    }

    private static getTiming(descriptor: number[]): DisplayTiming | null {
        const width = descriptor[2] | ((descriptor[4] & 0xf0) << 4);
        const height = descriptor[5] | ((descriptor[7] & 0xf0) << 4);
        if(!width || !height) return null;

        const horBlank = descriptor[3] | ((descriptor[4] & 0x0f) << 8);
        const vertBlank = descriptor[6] | ((descriptor[7] & 0x0f) << 8);
        const pixelClock = (descriptor[0] | (descriptor[1] << 8)) * 10000;
        const refreshRate = pixelClock / ((width + horBlank) * (height + vertBlank));
        return { width, height, refreshRate };
    }

    private static getDescriptorText(descriptor: number[]): string {
        const text = descriptor.slice(5);
        const end = text.findIndex(char => char === 0x0a || char === 0x00);
        return String.fromCharCode(...(end === -1 ? text : text.slice(0, end))).trim();
    }
}
