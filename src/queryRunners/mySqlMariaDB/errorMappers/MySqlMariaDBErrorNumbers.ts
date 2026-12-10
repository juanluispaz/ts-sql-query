/**
 * What an error number means, the case of `getMySqlMariaDBEngineErrorReason` that gives its reason. MySQL and MariaDB
 * share the numbers of the errors they had before MariaDB forked; the numbers each one added later can mean something
 * else on the other, so each engine has its own table, `MYSQL_ERROR_NUMBER_MEANINGS` and
 * `MARIADB_ERROR_NUMBER_MEANINGS`, built from the numbers both share and its own.
 */
export type MySqlMariaDBErrorNumberMeaning =
    | 'unique'
    | 'not null'
    | 'foreign key'
    | 'check'
    | 'too long'
    | 'out of range'
    | 'invalid json'
    | 'invalid encoding'
    | 'invalid format'
    | 'invalid file format'
    | 'invalid value'
    | 'invalid value for column'
    | 'invalid regular expression'
    | 'null not allowed'
    | 'sequence limit'
    | 'database not found'
    | 'table not found'
    | 'column not found'
    | 'routine not found'
    | 'index not found'
    | 'role not found'
    | 'sequence not found'
    | 'trigger not found'
    | 'collation not found'
    | 'object not found'
    | 'database already exists'
    | 'table already exists'
    | 'column already exists'
    | 'routine already exists'
    | 'trigger already exists'
    | 'index already exists'
    | 'object already exists'
    | 'ambiguous identifier'
    | 'duplicate identifier'
    | 'syntax'
    | 'division by zero'
    | 'cardinality'
    | 'invalid parameter'
    | 'missing parameter'
    | 'user defined'
    | 'routine'
    | 'permission denied'
    | 'authentication'
    | 'account locked'
    | 'authorization'
    | 'external data source'
    | 'statement timeout'
    | 'connection timeout'
    | 'cancelled'
    | 'connection'
    | 'too many connections'
    | 'out of memory'
    | 'disk full'
    | 'resource limit'
    | 'too many parameters'
    | 'too many statement elements'
    | 'statement too long'
    | 'statement too complex'
    | 'io read'
    | 'io write'
    | 'io close'
    | 'io delete'
    | 'io lock'
    | 'io unlock'
    | 'io file stat'
    | 'io file not found'
    | 'io access'
    | 'io fsync'
    | 'io seek'
    | 'io path'
    | 'configuration'
    | 'database corrupted'
    | 'sequence corrupted'
    | 'read only'
    | 'feature not supported'
    | 'invalid definition'
    | 'invalid reference'
    | 'invalid grouping'
    | 'invalid identifier'
    | 'invalid statement context'
    | 'deadlock'
    | 'lock timeout'
    | 'serialization failure'
    | 'active transaction'
    | 'transaction rolled back'
    | 'transaction outcome unknown'
    | 'unsupported transaction operation'
    | 'cursor invalid state'
    | 'wrong object type'
    | 'object invalid state'
    | 'object in use'
    | 'dependent objects still exist'
    | 'engine internal'
    | 'api misuse'
/** The error numbers of one meaning. */
export type MySqlMariaDBErrorNumberGroup = readonly [MySqlMariaDBErrorNumberMeaning, readonly number[]]

/** The error numbers that mean the same on MySQL and on MariaDB. */
export const MYSQL_MARIADB_ERROR_NUMBER_GROUPS: readonly MySqlMariaDBErrorNumberGroup[] = [
    ['unique', [1022, 1062, 1169, 1586, 1761, 1762, 1859]],
    ['not null', [1048]],
    ['foreign key', [1216, 1217, 1451, 1452, 3008]],
    ['too long', [1162, 1406, 3046, 3056]],
    ['out of range', [1264, 1690, 3020, 3048, 3049, 3050, 3051]],
    ['invalid format', [3055]],
    ['invalid value', [3033, 3034, 3035, 3036, 3037, 3038, 3039, 3040, 3041, 3042, 3043, 3045, 3047]],
    ['invalid value for column', [1265, 1292, 1366, 1367, 1411, 1416]],
    ['invalid regular expression', [1139]],
    ['null not allowed', [1138, 1263]],
    ['database not found', [1008, 1046, 1049]],
    ['table not found', [1051, 1109, 1146, 1824]],
    ['column not found', [1054, 1072]],
    ['routine not found', [1106, 1122, 1128, 1305, 1630]],
    ['index not found', [1091, 1176, 1191]],
    ['trigger not found', [3011]],
    ['collation not found', [1273]],
    ['object not found', [1477]],
    ['database already exists', [1007]],
    ['table already exists', [1050]],
    ['column already exists', [1060, 1110]],
    ['routine already exists', [1125, 1304]],
    ['index already exists', [1061, 1831]],
    ['object already exists', [1476, 1826]],
    ['ambiguous identifier', [1052, 1066]],
    ['syntax', [1064, 1149, 1800, 1801]],
    ['division by zero', [1365]],
    ['cardinality', [1058, 1136, 1172, 1222, 1241, 1242]],
    ['invalid parameter', [1107, 1108, 1210, 1230, 1231, 1232, 1277, 1318, 1330, 1331, 1332, 1333, 1414, 1582, 1583, 1584, 1758]],
    ['user defined', [1643, 1644]],
    ['routine', [3052, 3053]],
    ['permission denied', [1095, 1142, 1143, 1144, 1211, 1227, 1269, 1370, 1403, 1410, 3059]],
    ['authentication', [1045, 1698, 1873]],
    ['authorization', [1044, 1130]],
    ['external data source', [1201, 1429, 1430, 1431, 1432, 1433, 1875, 1876, 3006, 3022]],
    ['connection timeout', [1159, 1161]],
    ['cancelled', [1317]],
    ['connection', [1042, 1043, 1047, 1053, 1080, 1081, 1129, 1152, 1154, 1155, 1156, 1157, 1158, 1160, 1184, 1189, 1190, 1218, 3032]],
    ['too many connections', [1040, 1203]],
    ['out of memory', [1037, 1038, 1041, 1119, 1135, 1206, 1257, 3015, 3044]],
    ['disk full', [1114, 1197, 3019]],
    ['resource limit', [1104, 1118, 1226, 1258, 1461]],
    ['too many parameters', [1390]],
    ['too many statement elements', [1116, 1117]],
    ['statement too long', [1153, 1437]],
    ['statement too complex', [1436, 1473]],
    ['io read', [1018, 1024]],
    ['io write', [1004, 1006, 1026]],
    ['io lock', [1015]],
    ['io file stat', [1013]],
    ['io file not found', [1017]],
    ['io path', [1010, 1025, 1085, 1086, 1098]],
    ['configuration', [1193, 1238, 1284, 1286, 3003, 3009]],
    ['database corrupted', [1033, 1034, 1035, 1194, 1195, 1244, 1256, 1259, 1340, 1341, 1342, 1343, 1344, 1712, 3000]],
    ['read only', [1036, 1099, 1207, 1223, 1792]],
    [
        'feature not supported',
        [1112, 1115, 1148, 1163, 1164, 1178, 1235, 1312, 1314, 1335, 1336, 1415, 1460, 1506, 1699, 1740, 1845, 1846, 1865, 3005, 3012, 3031, 3060],
    ],
    [
        'invalid definition',
        [
            1005, 1063, 1067, 1068, 1069, 1070, 1071, 1073, 1074, 1075, 1089, 1113, 1121, 1167, 1170, 1171, 1173, 1215, 1239, 1252, 1280, 1281, 1291, 1320,
            1322, 1323, 1327, 1337, 1338, 1407, 1425, 1426, 1427, 1439, 1453, 1458, 1503, 1710, 1711, 1821, 1822, 1823, 1825, 1830, 3007, 3014, 3018,
        ],
    ],
    ['invalid reference', [1093, 1240, 1247, 1250, 1363]],
    ['invalid grouping', [1055, 1056, 1057, 1111, 1140, 1463, 3028, 3029]],
    ['invalid identifier', [1059, 1102, 1103, 1166, 1308, 1309, 1310, 3057]],
    [
        'invalid statement context',
        [1090, 1096, 1100, 1175, 1192, 1204, 1208, 1209, 1221, 1225, 1228, 1229, 1233, 1234, 1243, 1313, 1324, 1428, 1555, 1556, 3004, 3016],
    ],
    ['deadlock', [1213, 1614]],
    ['lock timeout', [1205, 1613, 3058]],
    ['serialization failure', [1020]],
    ['active transaction', [1179, 1568]],
    ['transaction rolled back', [1180, 1181, 1196, 1402]],
    ['cursor invalid state', [1325, 1326, 1420, 1421]],
    ['dependent objects still exist', [1553, 1828, 1829, 1832, 1833]],
    ['engine internal', [1032, 1287, 1554, 1681, 1741]],
]

/** Gives the table from an error number to its meaning, with the numbers of the groups given. */
export function mySqlMariaDBErrorNumberMeaningsOf(
    shared: readonly MySqlMariaDBErrorNumberGroup[],
    own: readonly MySqlMariaDBErrorNumberGroup[],
): Map<number, MySqlMariaDBErrorNumberMeaning> {
    const meanings = new Map<number, MySqlMariaDBErrorNumberMeaning>()
    addErrorNumberGroups(meanings, shared)
    addErrorNumberGroups(meanings, own)
    return meanings
}

/** Adds to the table the numbers of each group, with the meaning of the group. */
function addErrorNumberGroups(meanings: Map<number, MySqlMariaDBErrorNumberMeaning>, groups: readonly MySqlMariaDBErrorNumberGroup[]): void {
    for (let i = 0, length = groups.length; i < length; i++) {
        const [meaning, numbers] = groups[i]!
        for (let j = 0, numbersLength = numbers.length; j < numbersLength; j++) {
            meanings.set(numbers[j]!, meaning)
        }
    }
}
