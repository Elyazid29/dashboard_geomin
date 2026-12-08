-- Geomin: tabel Emas (gold) - idempoten
SET NOCOUNT ON;

IF OBJECT_ID('dbo.Dim_Header_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Dim_Header_Emas (
        BHID            varchar(100)  NOT NULL PRIMARY KEY,
        PROJECT         varchar(100)  NULL,
        PROSPECT        varchar(100)  NULL,
        HOLE_TYPE       varchar(50)   NULL,
        X               float         NULL,
        Y               float         NULL,
        Z               float         NULL,
        X_UTM           float         NULL,
        Y_UTM           float         NULL,
        Z_UTM           float         NULL,
        Latitude        float         NULL,
        Longitude       float         NULL,
        Total_Depth     float         NULL,
        DateStart       varchar(50)   NULL,
        DateFinish      varchar(50)   NULL,
        Komoditas       varchar(50)   NULL CONSTRAINT DF_Dim_Header_Emas_Komoditas DEFAULT ('Emas'),
        Tahun           int           NULL,
        Flag_RKAB       bit           NULL CONSTRAINT DF_Dim_Header_Emas_FlagRKAB DEFAULT (1),
        TanggalMulai    date          NULL,
        TanggalSelesai  date          NULL,
        Created_At      datetime      NULL CONSTRAINT DF_Dim_Header_Emas_CreatedAt DEFAULT (GETDATE())
    );
    PRINT 'Created dbo.Dim_Header_Emas';
END
ELSE PRINT 'Exists dbo.Dim_Header_Emas';

IF OBJECT_ID('dbo.Fact_Assay_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Fact_Assay_Emas (
        ID              int IDENTITY(1,1) NOT NULL PRIMARY KEY,
        PROJECT         varchar(100)  NULL,
        BHID            varchar(100)  NULL,
        BHID_ORI        varchar(100)  NULL,
        [FROM]          float         NULL,
        [TO]            float         NULL,
        INTERVAL        float         NULL,
        QC_TYPE         varchar(50)   NULL,
        SAMPLE_TYPE     varchar(100)  NULL,
        SAMPLE_METHOD   varchar(100)  NULL,
        SAMPLE_NUM      varchar(100)  NULL,
        DESPATCH_ID     varchar(100)  NULL,
        Au_ppm          float         NULL,
        Ag_ppm          float         NULL,
        As_ppm          float         NULL,
        Cu_ppm          float         NULL,
        Pb_ppm          float         NULL,
        Zn_ppm          float         NULL,
        Sb_ppm          float         NULL,
        Hg_ppm          float         NULL,
        Fe_pct          float         NULL,
        S_pct           float         NULL,
        Mn_ppm          float         NULL,
        Bi_ppm          float         NULL,
        Mo_ppm          float         NULL,
        Ni_ppm          float         NULL,
        Co_ppm          float         NULL,
        BATCH_NUMBER    varchar(100)  NULL,
        Created_At      datetime      NULL CONSTRAINT DF_Fact_Assay_Emas_CreatedAt DEFAULT (GETDATE())
    );
    CREATE INDEX IX_Fact_Assay_Emas_BHID ON dbo.Fact_Assay_Emas (BHID);
    PRINT 'Created dbo.Fact_Assay_Emas';
END
ELSE PRINT 'Exists dbo.Fact_Assay_Emas';

IF OBJECT_ID('dbo.Tmp_Compile_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Tmp_Compile_Emas (
        PROJECT         varchar(100)  NULL,
        BHID            varchar(100)  NULL,
        BHID_ORI        varchar(100)  NULL,
        [FROM]          float         NULL,
        [TO]            float         NULL,
        INTERVAL        float         NULL,
        QC_TYPE         varchar(50)   NULL,
        SAMPLE_TYPE     varchar(100)  NULL,
        SAMPLE_METHOD   varchar(100)  NULL,
        SAMPLE_NUM      varchar(100)  NULL,
        DESPATCH_ID     varchar(100)  NULL,
        Au_ppm          float         NULL,
        Ag_ppm          float         NULL,
        As_ppm          float         NULL,
        Cu_ppm          float         NULL,
        Pb_ppm          float         NULL,
        Zn_ppm          float         NULL,
        Sb_ppm          float         NULL,
        Hg_ppm          float         NULL,
        Fe_pct          float         NULL,
        S_pct           float         NULL,
        Mn_ppm          float         NULL,
        Bi_ppm          float         NULL,
        Mo_ppm          float         NULL,
        Ni_ppm          float         NULL,
        Co_ppm          float         NULL,
        BATCH_NUMBER    varchar(100)  NULL
    );
    PRINT 'Created dbo.Tmp_Compile_Emas';
END
ELSE PRINT 'Exists dbo.Tmp_Compile_Emas';

IF OBJECT_ID('dbo.Fact_QAQC_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Fact_QAQC_Emas (
        PROJECT         varchar(100)  NULL,
        BHID            varchar(100)  NULL,
        BHID_ORI        varchar(100)  NULL,
        QC_TYPE         varchar(50)   NULL,
        STANDARD_ID     varchar(100)  NULL,
        SAMPLE_NUM      varchar(100)  NULL,
        DESPATCH_ID     varchar(100)  NULL,
        QC_SOURCE       varchar(100)  NULL,
        BATCH_NUMBER    varchar(100)  NULL,
        Au_ppm          float         NULL,
        Ag_ppm          float         NULL,
        As_ppm          float         NULL,
        Cu_ppm          float         NULL,
        Pb_ppm          float         NULL,
        Zn_ppm          float         NULL,
        Sb_ppm          float         NULL,
        Hg_ppm          float         NULL,
        Fe_pct          float         NULL,
        S_pct           float         NULL
    );
    PRINT 'Created dbo.Fact_QAQC_Emas';
END
ELSE PRINT 'Exists dbo.Fact_QAQC_Emas';

IF OBJECT_ID('dbo.Tmp_QAQC_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Tmp_QAQC_Emas (
        PROJECT         varchar(100)  NULL,
        BHID            varchar(100)  NULL,
        BHID_ORI        varchar(100)  NULL,
        QC_TYPE         varchar(50)   NULL,
        STANDARD_ID     varchar(100)  NULL,
        SAMPLE_NUM      varchar(100)  NULL,
        DESPATCH_ID     varchar(100)  NULL,
        QC_SOURCE       varchar(100)  NULL,
        BATCH_NUMBER    varchar(100)  NULL,
        Au_ppm          float         NULL,
        Ag_ppm          float         NULL,
        As_ppm          float         NULL,
        Cu_ppm          float         NULL,
        Pb_ppm          float         NULL,
        Zn_ppm          float         NULL,
        Sb_ppm          float         NULL,
        Hg_ppm          float         NULL,
        Fe_pct          float         NULL,
        S_pct           float         NULL
    );
    PRINT 'Created dbo.Tmp_QAQC_Emas';
END
ELSE PRINT 'Exists dbo.Tmp_QAQC_Emas';

IF OBJECT_ID('dbo.Fact_Survey_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Fact_Survey_Emas (
        PROJECT      varchar(100) NULL,
        BHID         varchar(100) NULL,
        BHID_ORI     varchar(100) NULL,
        SURVEY       varchar(100) NULL,
        DEPTH        float        NULL,
        AZIMUTH      float        NULL,
        INCLINE      float        NULL,
        UP_DN        float        NULL,
        QAQC_DATA    varchar(100) NULL,
        SOURCE       varchar(100) NULL
    );
    CREATE INDEX IX_Fact_Survey_Emas_BHID ON dbo.Fact_Survey_Emas (BHID);
    PRINT 'Created dbo.Fact_Survey_Emas';
END
ELSE PRINT 'Exists dbo.Fact_Survey_Emas';

IF OBJECT_ID('dbo.Fact_Litho_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Fact_Litho_Emas (
        PROJECT           varchar(100)  NULL,
        BHID              varchar(100)  NULL,
        BHID_ORI          varchar(100)  NULL,
        [FROM]            float         NULL,
        [TO]              float         NULL,
        INTERVAL          float         NULL,
        LITHO_ORI         varchar(100)  NULL,
        LITHO_CODE        varchar(100)  NULL,
        LITHO_ADJUST      varchar(100)  NULL,
        VEIN_ADJUST       varchar(100)  NULL,
        DESCRIPTION_ORI   varchar(1000) NULL,
        DATA_SOURCE       varchar(100)  NULL
    );
    CREATE INDEX IX_Fact_Litho_Emas_BHID ON dbo.Fact_Litho_Emas (BHID);
    PRINT 'Created dbo.Fact_Litho_Emas';
END
ELSE PRINT 'Exists dbo.Fact_Litho_Emas';

IF OBJECT_ID('dbo.Fact_Alteration_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Fact_Alteration_Emas (
        PROJECT           varchar(100) NULL,
        BHID              varchar(100) NULL,
        BHID_ORI          varchar(100) NULL,
        [FROM]            float        NULL,
        [TO]              float        NULL,
        INTERVAL          float        NULL,
        ALT_ORI1          varchar(100) NULL,
        ALT_ORI2          varchar(100) NULL,
        ALT_ADJUST_CODE   varchar(100) NULL,
        ALT_ADJUST_NUM    float        NULL,
        SOURCE            varchar(100) NULL
    );
    CREATE INDEX IX_Fact_Alteration_Emas_BHID ON dbo.Fact_Alteration_Emas (BHID);
    PRINT 'Created dbo.Fact_Alteration_Emas';
END
ELSE PRINT 'Exists dbo.Fact_Alteration_Emas';

IF OBJECT_ID('dbo.Fact_Mineralization_Emas', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Fact_Mineralization_Emas (
        PROJECT           varchar(100)  NULL,
        BHID              varchar(100)  NULL,
        BHID_ORI          varchar(100)  NULL,
        [FROM]            float         NULL,
        [TO]              float         NULL,
        INTERVAL          float         NULL,
        MIN_ORI1          varchar(100)  NULL,
        MIN_ORI2          varchar(100)  NULL,
        OXIDE_1           varchar(100)  NULL,
        OXIDE_2           varchar(100)  NULL,
        MIN_ADJUST_CODE   varchar(100)  NULL,
        MIN_DESCRPTION    varchar(1000) NULL,
        SOURCE            varchar(100)  NULL
    );
    CREATE INDEX IX_Fact_Mineralization_Emas_BHID ON dbo.Fact_Mineralization_Emas (BHID);
    PRINT 'Created dbo.Fact_Mineralization_Emas';
END
ELSE PRINT 'Exists dbo.Fact_Mineralization_Emas';
